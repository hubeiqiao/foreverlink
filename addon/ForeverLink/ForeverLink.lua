-- ForeverLink: publishes the player's own state as compact records that the
-- client writes to its log files, so a local companion can read them live.
-- Read-only: it never acts on the character, the auction house or other players.

local ADDON_NAME, addon = ...
local VERSION = "0.4.87"
local PREFIX = "FLK1"
local CHUNK = 800        -- characters of payload per line
local session = string.format("%x", (time() % 1048576) * 1000 + math.random(0, 999))
local seq = 0
local lastHash = {}
local pending = {}
local frame = CreateFrame("Frame")
local db, chardb
local beating = false
local function isPlainString(value)
  return type(value) == "string" and not (issecretvalue and issecretvalue(value))
end

local function characterKey()
  local name, realm = UnitFullName("player")
  return name .. "-" .. ((realm and realm ~= "") and realm or GetRealmName())
end

---------------------------------------------------------------------------
-- JSON encoding (no "|" ever reaches the chat frame: it starts escape codes)
---------------------------------------------------------------------------
local function esc(s)
  return (s:gsub('[%c"\\|]', function(c)
    if c == '"' then return '\\"' end
    if c == "\\" then return "\\\\" end
    return string.format("\\u%04x", c:byte())
  end))
end

local encode
local jsonNull = {} -- absent field in a positional compatibility row
local function isArray(t)
  local n = 0
  for k in pairs(t) do
    if type(k) ~= "number" or k < 1 or k % 1 ~= 0 then return false end
    n = n + 1
  end
  return n == #t
end

encode = function(v, out)
  local t = type(v)
  if t == "nil" or v == jsonNull then out[#out + 1] = "null"
  elseif t == "boolean" then out[#out + 1] = v and "true" or "false"
  elseif t == "number" then
    if v ~= v or v == math.huge or v == -math.huge then out[#out + 1] = "null"
    elseif v % 1 == 0 and math.abs(v) < 2^53 then out[#out + 1] = v == 0 and "0" or string.format("%.0f", v) -- not "%d", which can stop at 2^31
    else out[#out + 1] = string.format("%.4f", v) end
  elseif t == "string" then out[#out + 1] = '"' .. esc(v) .. '"'
  elseif t == "table" then
    if isArray(v) then
      out[#out + 1] = "["
      for i = 1, #v do
        if i > 1 then out[#out + 1] = "," end
        encode(v[i], out)
      end
      out[#out + 1] = "]"
    else
      local keys = {}
      for k in pairs(v) do keys[#keys + 1] = tostring(k) end
      table.sort(keys)
      out[#out + 1] = "{"
      for i, k in ipairs(keys) do
        if i > 1 then out[#out + 1] = "," end
        out[#out + 1] = '"' .. esc(k) .. '":'
        local val = v[k]
        if val == nil then val = v[tonumber(k)] end
        encode(val, out)
      end
      out[#out + 1] = "}"
    end
  else out[#out + 1] = "null" end
end

local function json(v)
  local out = {}
  encode(v, out)
  return table.concat(out)
end

---------------------------------------------------------------------------
-- Sinks: each writes one text line somewhere the client may log.
-- The probe decides which ones actually reach a log file on this client.
---------------------------------------------------------------------------
local ownFrame
local sinks = {}

-- Main channel. C_Log.LogMessage lines land in Logs/General.log as "[N][Lua] <text>".
-- The client buffers about 96 KiB before writing, so after a batch we log padding that
-- pushes the buffer to disk at once (technique from Witchcraft's LogCarrier, MIT,
-- github.com/Geraldlol/witchcraft). /flk pad 0 turns the padding off for measurement.
-- The slowest call of each piece of work since login, for /flk perf. Shown to the player only, never logged.
frame.slow = {}
function frame.timed(name, fn, ...)
  local clock = debugprofilestop
  local began = type(clock) == "function" and clock()
  local ok, err = pcall(fn, ...)
  if type(began) == "number" then
    local took, row = clock() - began, frame.slow[name]
    if not row then row = { most = 0, over = 0 }; frame.slow[name] = row end
    row.most = math.max(row.most, took)
    if took > 5 then row.over = row.over + 1 end
  end
  if not ok then error(err, 0) end
end

local PAD = "FLKP" .. string.rep("0", 3996)
local PAD_GAP = 2 -- seconds: at most one padding burst per gap, so bursts of records share it
-- Running, looting and buffs change these all the time, and each burst makes the client write to the disk.
frame.routine = { pos = 30, auras = 30, stats = 30, meta = 30, travel = 30, bags = 10, quests = 10 }
local padDue, lastPad = nil, -100
local function flushPad(now)
  padDue = nil
  lastPad = GetTime and GetTime() or 0
  local n = db and db.padLines or 25
  if n <= 0 or not (C_Log and C_Log.LogMessage) then return end
  -- A few lines per frame, so the padding is never one long frame. At logout no later frame comes.
  local function pour()
    frame.timed("log", function() for _ = 1, now == true and n or math.min(n, 5) do C_Log.LogMessage(PAD) end end)
    n = n - 5
    if n > 0 and now ~= true then C_Timer.After(0, pour) end
  end
  pour()
end
sinks.clog = function(line)
  if not (C_Log and C_Log.LogMessage) then return false end
  C_Log.LogMessage(line)
  local now = GetTime and GetTime() or 0
  local due = math.max(now, lastPad + (frame.routineNow or PAD_GAP))
  if not padDue or due < padDue then -- other news does not wait for a routine burst
    padDue = due
    C_Timer.After(due - now, function() if padDue == due then flushPad() end end)
  end
  return true
end

sinks.chat = function(line)
  local cf = DEFAULT_CHAT_FRAME
  if not cf then return false end
  cf:AddMessage(line, 0.5, 0.5, 0.5)
  -- Keep the visible chat clean when the client supports removal.
  if cf.RemoveMessagesByPredicate then
    cf:RemoveMessagesByPredicate(function(text)
      return isPlainString(text) and text:sub(1, #PREFIX) == PREFIX
    end)
  end
  return true
end

sinks.hiddenchat = function(line)
  for i = (NUM_CHAT_WINDOWS or 10), 1, -1 do
    local cf = _G["ChatFrame" .. i]
    if cf and not cf:IsShown() and cf ~= DEFAULT_CHAT_FRAME then
      cf:AddMessage(line)
      return true
    end
  end
  return false
end

sinks.frame = function(line)
  if not ownFrame then
    ownFrame = CreateFrame("ScrollingMessageFrame", nil, UIParent)
    ownFrame:SetSize(1, 1)
    ownFrame:SetMaxLines(50)
    ownFrame:SetFontObject(ChatFontNormal or GameFontNormal)
    ownFrame:Hide()
  end
  ownFrame:AddMessage(line)
  return true
end

sinks.console = function(line)
  if type(ConsoleEcho) ~= "function" then return false end
  ConsoleEcho(line, false, "")
  return true
end


local function activeSinks()
  local list = {}
  for name in pairs(db.sinks) do
    if db.sinks[name] and sinks[name] then list[#list + 1] = name end
  end
  table.sort(list)
  return list
end

local function writeLine(sinkName, line)
  local ok, res = pcall(sinks[sinkName], line)
  return ok and res
end

-- Record line: FLK1 <session> <seq> <type> <part>/<total> <epoch> <payload chunk>
-- Splits text into pieces of at most size bytes without cutting a UTF-8 character.
local function chunks(body, size)
  local out, start = {}, 1
  while start <= #body do
    local stop = math.min(#body, start + size - 1)
    while stop < #body and stop > start do
      local b = body:byte(stop + 1)
      if b < 128 or b >= 192 then break end -- next byte starts a character
      stop = stop - 1
    end
    out[#out + 1] = body:sub(start, stop)
    start = stop + 1
  end
  if #out == 0 then out[1] = "" end
  return out
end

local function writePart(sink, record, kind, part, total, at, chunk)
  return writeLine(sink, string.format("%s %s %d %s %d/%d %d %s", PREFIX, session, record, kind, part, total, at, chunk))
end

local function publish(kind, body, now, targets)
  seq = seq + 1
  local written = true
  for _, sinkName in ipairs(targets) do
    local list = chunks(body, CHUNK)
    for part, chunk in ipairs(list) do
      if not writePart(sinkName, seq, kind, part, #list, now, chunk) then written = false end
    end
  end
  return written
end

-- Released helpers index recipes by profession and preserve each name up to 512 characters.
-- Reserve one key per observation so a new capture replaces only its own supplement. Never
-- put a whole player, mailbox, chat, combat identity or other unrestricted record here.
local supplementFields = {
  guildbank = {"guild", "viewableTabs", "tabs"},
  bank = {"emptySlots"}, bagSlots = {"slots"}, bankSlots = {"slots"}, bankNames = {"itemNames", "slots"}, equipQuality = {"items"}, recipeColors = {"rank", "check", "colors", "needs"},
  craftCooldowns = {"complete", "installationId", "sequence", "coverage", "rows"},
  encounterEnd = {"id"}, deaths = {"list"}, gearAdvice = {"class", "spec", "slots"}, actionbars = {"bindings"}, pet = {"demons"}, pvp = {"rankPoints", "matches", "season", "nextReward"},
  travel = {"flights", "options"}, player = {"name"}, group = {"group", "rested"}, hello = {"caps"},
  meta = {"hearthCooldown"}, stats = {"rangedHitModifier"}, legacy = {"earned", "spent", "max"},
  exploration = {"zones"}, legacyChallenges = {"items"},
  auctionPending = {"notices", "owned", "lots"}, auctionResults = {"items", "pendingDeposits"},
  owner = {"token", "since", "siblings", "open"}, ledgerDays = {"from", "recorded", "kinds", "first", "days", "unread"},
  guideStep = {"state", "guide", "group", "step", "total", "steps"}, statistics = {"rows"},
  bossHealth = {"file", "since", "rows"}, ownfights = {"v", "fights", "meter"}, mobfights = {"v", "fights"}, bagLayout = {"slots"}, bankLayout = {"slots"},
  timeLedger = {"file", "since", "first", "rows", "places", "quests", "levels", "gold"},
  lootLedger = {"file", "since", "rows", "names", "skipped"}, vendors = {"file", "since", "rows", "more", "skipped"},
  gearListings = {"v", "at", "quick", "part", "level", "seen", "beaten", "more", "unread", "why", "load", "stats", "texts", "rows", "names", "own", "ownNames"},
  gearReading = {"at", "state", "reason", "part", "kept"},
  skills = {"other", "collapsed"}, talents = {"specGroups", "unspentGroups", "unreadGroups"},
  statsSheet = {"dodge", "parry", "block", "blockValue", "defense", "spellPower", "spellHealing", "spellCrit", "hit", "haste", "expertise",
    "armorPenetration", "spellPenetration", "mainDamage", "offDamage", "itemLevel", "attributeBuffs"},
  rep = {"flags"}, currencies = {"currencyDetails", "currencyCollapsed"}, spellbook = {"passive", "lowRanks", "future", "futureTotal"},
  barExtras = {"other", "stances"}, hiddenNow = {"kinds", "partialBuffs", "readAt"}, readFailures = {"rows"}, checked = {"readAt", "kinds", "failed"},
  beastTraining = {"readAt", "pet", "hidden", "names", "rows", "earlier"},
  stable = {"readAt", "slots", "maxSlots", "nextCost", "pets"}, gearSets = {"usable", "sets"}, titles = {"current", "known"},
  legacyTrack = {"level", "levels"}, weaponEnchants = {"readAt", "rows"}, petCare = {"name", "level", "xp", "xpNeeded", "foods", "changed"},
  completedQuests = {"base", "gaps"}, completedQuestsNew = {"base", "gaps"}, questDetail = {"logged", "read", "collapsed", "rows"},
  mountList = {"total", "unread", "rows"}, petList = {"total", "rows"}, toyList = {"total", "of", "listed", "rows"}, appearances = {"rows"},
  flightMap = {"total", "rows"}, lockoutDetail = {"rows", "world"}, auctionBids = {"own", "bids", "partialHouses"}, hintUse = {"rows"},
}
local packSupplement
do
  -- Pack repeated fields by position. Only include the columns missing from older auction rows.
  -- A missing optional value differs from false (e.g. an incomplete challenge).
  local function packRows(rows, columns, criteria)
    if not rows then return nil end
    local out = {}
    for i, row in ipairs(rows) do
      local values = {}
      for j, field in ipairs(columns) do
        local value = row[field]
        if field == "criteria" then value = packRows(value, criteria) end
        if value == nil then value = jsonNull end
        values[j] = value
      end
      while values[#values] == jsonNull do values[#values] = nil end
      out[i] = values
    end
    return out
  end

  function packSupplement(key, extra)
    if key == "legacyChallenges" then
      extra.items = packRows(extra.items, {"id", "completed", "criteriaCount", "criteria", "date", "accountWide", "wasEarnedByMe"},
        {"i", "done", "have", "need", "id"})
    elseif key == "questDetail" then
      extra.rows = packRows(extra.rows, {"id", "frequency", "tagID", "tag", "group", "tracked", "shareable", "xp", "money", "items", "choices"})
    elseif key == "auctionResults" then
      extra.items = packRows(extra.items, {"item", "at", "status", "pricePaid", "deliveredAt"})
    elseif key == "exploration" then
      extra.zones = packRows(extra.zones, {"mapID", "artID", "explored"})
      -- Overlay IDs are sorted and often consecutive. Keep the native list untouched.
      for _, zone in ipairs(extra.zones) do
        local gaps, previous = {}, 0
        for i, id in ipairs(zone[3]) do gaps[i], previous = id - previous, id end
        zone[3] = gaps
      end
    elseif key == "hello" then
      local names, bits = {}, {}
      for name in pairs(extra.caps) do names[#names + 1] = name end
      table.sort(names)
      for i, name in ipairs(names) do bits[i] = extra.caps[name] and "1" or "0" end
      extra.caps = table.concat(bits)
    elseif key == "equipQuality" then
      -- Pairs of inventory slot and quality. Every other item field already reaches released helpers.
      local quality = {}
      for _, row in ipairs(extra.items) do
        if row[3] and row[3].quality then quality[#quality + 1] = { row[1], row[3].quality } end
      end
      extra.items, extra.quality = nil, quality[1] and quality or nil
    elseif key == "bankNames" then
      -- "id name|id name", the bank bags first, then the newest items, which addon catalogs lack most often.
      -- Released helpers resend this with every reply, so stop at 1500 bytes. Newer helpers send every name.
      local names, ids, first, list, size = extra.itemNames or {}, {}, {}, {}, 0
      for _, row in ipairs(extra.slots or {}) do first[tostring(row[4])] = true end
      for id in pairs(names) do ids[#ids + 1] = id end
      table.sort(ids, function(a, b)
        if first[a] ~= first[b] then return first[a] == true end
        return tonumber(a) > tonumber(b)
      end)
      for _, id in ipairs(ids) do
        local entry = id .. " " .. names[id]
        if size + #entry + 1 > 1500 then break end
        if not entry:find("|", 1, true) then list[#list + 1], size = entry, size + #entry + 1 end
      end
      extra.slots, extra.itemNames = nil, list[1] and table.concat(list, "|") or nil
    end
  end
end

-- Maximum encoded recipe bytes by kind. Never send a partial JSON record.
local supplementKiB = {guildbank = 32, recipeColors = 6, craftCooldowns = 16, travel = 8, legacyChallenges = 16, exploration = 8,
  auctionPending = 4, auctionResults = 8, gearAdvice = 8, actionbars = 16, pet = 8, pvp = 12, group = 4, deaths = 16, bankNames = 4, ledgerDays = 4, guideStep = 4, statistics = 16,
  skills = 6, statsSheet = 2, rep = 4, currencies = 10, spellbook = 24, barExtras = 4,
  beastTraining = 16, stable = 8, gearSets = 12, titles = 8, legacyTrack = 8,
  completedQuests = 16, completedQuestsNew = 2, questDetail = 14, mountList = 12, petList = 12, toyList = 12, appearances = 4, flightMap = 12,
  lockoutDetail = 6, auctionBids = 10, hiddenNow = 16, readFailures = 2, hintUse = 2,
  bossHealth = 4, ownfights = 16, mobfights = 12, bagLayout = 4, bankLayout = 12, timeLedger = 8, lootLedger = 8, vendors = 8, gearListings = 16}
local function supplement(kind, payload, now, targets)
  local missing = kind:match("^(.+)%.unavailable$")
  local key = missing or kind
  local fields = supplementFields[key]
  if not fields then return end
  local extra = {}
  if not missing then
    for _, field in ipairs(fields) do extra[field] = payload[field] end
    if not next(extra) then return end
    packSupplement(key, extra)
    if not next(extra) then return end
  elseif key ~= "travel" and key ~= "exploration" and key ~= "legacyChallenges" and key ~= "gearAdvice"
    and key ~= "ledgerDays" and key ~= "guideStep" and key ~= "lootLedger" then
    return
  end
  -- Released Workers from 0.4.10 ignore professions longer than 120 characters.
  -- Helpers 0.4.35+ strip !FLK1:. Keep fields they still drop (including verified empty
  -- bank slots and crafting cooldowns) under !FLK2:. Group and rested experience share a key beside the player name.
  -- Later helpers also drop !FLK2:bank, so container sizes and bank names have keys of their own.
  local second = key == "recipeColors" or key == "bank" or key == "craftCooldowns" or key == "gearAdvice" or key == "actionbars"
    or key == "pet" or key == "pvp" or key == "group" or key == "guildbank" or key == "hello" or key == "deaths"
    or key == "bagSlots" or key == "bankSlots" or key == "owner"
    or key == "bankNames" or key == "equipQuality" or key == "ledgerDays" or key == "guideStep" or key == "statistics"
    or key == "bossHealth" or key == "ownfights" or key == "mobfights" or key == "bagLayout" or key == "bankLayout" or key == "timeLedger" or key == "lootLedger" or key == "vendors" or key == "gearListings" or key == "gearReading"
    or key == "skills" or key == "talents" or key == "statsSheet" or key == "rep" or key == "currencies" or key == "spellbook" or key == "barExtras" or key == "hiddenNow" or key == "readFailures" or key == "checked"
    or key == "beastTraining" or key == "stable" or key == "gearSets" or key == "titles" or key == "legacyTrack" or key == "weaponEnchants" or key == "petCare"
    or key == "completedQuests" or key == "completedQuestsNew" or key == "questDetail" or key == "mountList" or key == "petList"
    or key == "toyList" or key == "appearances" or key == "flightMap" or key == "lockoutDetail" or key == "auctionBids" or key == "hintUse"
  local name = (second and "!FLK2:" or "!FLK1:") .. key
  name = name .. string.rep("_", 121 - #name)
  -- A separate key per window prevents another profession from overwriting it.
  if key == "recipeColors" then name = name .. payload.profession end
  local function carrier(body)
    local rows = {}
    for i, piece in ipairs(chunks(body, 500)) do rows[i] = {name = piece} end
    return json({profession = name, count = #rows, recipes = rows})
  end
  local body = carrier(missing and "false" or json(extra))
  if #body > (supplementKiB[key] or 1) * 1024 then
    if key == "craftCooldowns" then return end
    -- Clear the previous supplement, preserving all native fields. Never imply a partial list is complete.
    body = key == "hiddenNow" and carrier(json({kinds = extra.kinds})) or carrier("false")
  end
  -- Log only. Do not replace db.last.recipes or a learned profession's dedupe state.
  return publish("recipes", body, now, targets)
end

local function emit(kind, payload, force)
  local ok, body = pcall(json, payload)
  if not ok then
    -- Restricted values (newer clients, in combat) can fail to encode: retry after combat.
    pending[kind] = true
    return
  end
  if not force and lastHash[kind] == body then return end
  lastHash[kind] = body
  db.last = db.last or {}
  if kind == "pos" or kind == "pos.unavailable" or kind == "auras" or kind == "auras.unavailable" then
    local previous = kind:match("^(.+)%.unavailable$") or kind .. ".unavailable"
    db.last[previous], lastHash[previous] = nil, nil
  end
  if kind ~= "moneyLoot" and kind ~= "death" and kind ~= "combatIdentity" and kind ~= "threat" then
    -- A save can be the only upload of a session. Its equipment names the login it belongs to. The log line does not.
    local stored = kind == "equip" and frame.login and body:sub(-1) == "}" and #body > 2
      and body:sub(1, -2) .. ',"login":' .. json(frame.login) .. "}" or body
    db.last[kind] = { t = time(), body = stored, owner = characterKey(), session = session }
  end
  local now = time()
  local targets = kind == "combatIdentity" and {"clog"} or activeSinks()
  frame.routineNow = frame.routine[kind]
  publish(kind, body, now, targets)
  supplement(kind, payload, now, targets)
  if kind == "player" then
    supplement("group", payload, now, targets)
    local read, who = pcall(frame.ownerRecord)
    frame.ownerSent = read and who and supplement("owner", who, now, targets) or nil
  end
  if kind == "bags" then supplement("bagSlots", payload, now, targets) end
  if kind == "bank" then
    supplement("bankSlots", payload, now, targets)
    supplement("bankNames", payload, now, targets)
  end
  if kind == "equip" then supplement("equipQuality", payload, now, targets) end
  if kind == "stats" then supplement("statsSheet", payload, now, targets) end
  if kind == "meta" then supplement("currencies", payload, now, targets) end
  if kind == "actionbars" then supplement("barExtras", payload, now, targets) end
  frame.routineNow = nil
  return now
end

-- The last recipe list or full scan that was read and not kept, per profession or house. Released helpers drop the text of
-- an "error" record, so a carrier brings the reason: codes and counts, no names.
frame.failures = {}
function frame.readFailed(row)
  local rows = {row}
  for _, old in ipairs(frame.failures) do
    if #rows < 8 and (old.kind ~= row.kind or old.id ~= row.id or old.house ~= row.house) then rows[#rows + 1] = old end
  end
  frame.failures = rows
  supplement("readFailures", {rows = rows}, row.at, activeSinks())
end

-- How often each suggestion was shown and opened (Hints.lua). Counts only.
if type(addon) == "table" then
  function addon.sendHintUse(rows) supplement("hintUse", {rows = rows}, time(), activeSinks()) end
end

---------------------------------------------------------------------------
-- Collectors. Each returns a table, or nil plus a reason when unavailable.
---------------------------------------------------------------------------
local function has(path)
  local cur = _G
  for part in path:gmatch("[^.]+") do
    if type(cur) ~= "table" then return false end
    cur = cur[part]
  end
  return cur ~= nil
end

frame.unread = 0
local function api(fn, ...)
  if type(fn) ~= "function" then frame.unread = frame.unread + 1; return end
  -- Keep nil holes, including GetItemInfo's bind type and set ID at positions 14 and 16.
  local ok, a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p = pcall(fn, ...)
  if not ok or issecretvalue and issecretvalue(a) then frame.unread = frame.unread + 1 end
  if ok then return a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p end
end

-- The safe read. It calls the first function that exists in "C_Item.GetItemCount|GetItemCount". Name the C_ one first:
-- its plain twin is there only while the player's loadDeprecationFallbacks setting is on. A missing function, an
-- error and a hidden value all give nil. Never put "or 0" or "or false" behind it: those are facts about the character.
function frame.fetch(names, ...)
  local fn
  for name in names:gmatch("[^|]+") do
    fn = _G
    for part in name:gmatch("[^.]+") do fn = type(fn) == "table" and fn[part] or nil end
    if type(fn) == "function" then break end
  end
  local function open(value) if not (issecretvalue and issecretvalue(value)) then return value end end
  local a, b, c, d, e = api(fn, ...)
  return open(a), open(b), open(c), open(d), open(e)
end

-- The same values with the hidden ones as nil. Code may neither compare, add nor test a hidden value.
function frame.open(...)
  local values, count = { ... }, select("#", ...)
  for i = 1, count do
    if issecretvalue and issecretvalue(values[i]) then values[i], frame.unread = nil, frame.unread + 1 end
  end
  return unpack(values, 1, count)
end

-- An empty list says that there is nothing. When a read has failed since the mark, nobody knows that, so it is nil.
function frame.listed(rows, mark)
  if next(rows) ~= nil or frame.unread == mark then return rows end
end

-- China realms: their operator bans players for storing or sending other players' data. Players elsewhere
-- also use the zhCN client, so the language counts only when neither the region nor the portal can be read.
do
  local region = api(GetCurrentRegion)
  local portal = api(C_CVar and C_CVar.GetCVar or GetCVar, "portal")
  region = type(region) == "number" and region > 0 and region or nil
  portal = isPlainString(portal) and portal ~= "" and portal:upper() or nil
  frame.china = region == 5 or portal == "CN" or not (region or portal) and api(GetLocale) == "zhCN"
  if type(addon) == "table" then addon.china = frame.china end
end

-- What hit the player before each death, from the client's own death recap. The client hides it until
-- combat ends, so retry for five minutes. Only creature names are kept, never another player's.
local function recordDeath()
  local at, tries = time(), 0
  local zone, instance, kind = GetRealZoneText and GetRealZoneText(), GetInstanceInfo()
  local boss = frame.fetch("C_InstanceEncounter.IsEncounterInProgress|IsEncounterInProgress")
  if type(boss) ~= "boolean" then boss = nil end
  local function plain(v, want)
    if issecretvalue and issecretvalue(v) then error("restricted") end
    if type(v) == want then return v end
  end
  local function clip(v)
    v = plain(v, "string")
    if v and v ~= "" and #v <= 96 then return v end
  end
  local function read()
    local events = C_DeathRecap.GetRecapEvents()
    if type(events) ~= "table" then return end
    local rows = {}
    for _, e in ipairs(events) do
      local stamp = plain(e.timestamp, "number")
      -- Skip an earlier death's recap that is still the newest one.
      if stamp and math.abs(stamp - at) <= 15 then
        local guid = plain(e.sourceGUID, "string") or ""
        local creature = guid:find("^Creature%-") or guid:find("^Vehicle%-")
        rows[#rows + 1] = {stamp = stamp, id = plain(e.spellId, "number"), spell = clip(e.spellName),
          env = clip(e.environmentalType), by = creature and clip(e.sourceName) or nil,
          player = guid:find("^Player%-") and true or nil, amount = plain(e.amount, "number"),
          overkill = plain(e.overkill, "number"), hp = plain(e.currentHP, "number")}
        local row = rows[#rows]
        if row.overkill and row.overkill <= 0 then row.overkill = nil end
      end
    end
    if #rows == 0 then return end
    table.sort(rows, function(a, b) return a.stamp > b.stamp end)
    local last = rows[1].stamp
    for i = #rows, 1, -1 do
      if i > 8 then rows[i] = nil else rows[i].before, rows[i].stamp = last - rows[i].stamp, nil end
    end
    return rows, plain(C_DeathRecap.GetRecapMaxHealth and C_DeathRecap.GetRecapMaxHealth(), "number")
  end
  local function attempt()
    tries = tries + 1
    local ok, hits, maxHealth
    if not api(InCombatLockdown) then ok, hits, maxHealth = pcall(read) end
    if not (ok and hits) then
      if tries < 100 then C_Timer.After(3, attempt) end
      return
    end
    local list = chardb.deaths or {}
    chardb.deaths = list
    table.insert(list, 1, {at = at, zone = zone, instance = kind ~= "none" and instance or nil,
      -- Addons up to 0.4.70 also wrote false when the read failed. The mark says that this one was read.
      boss = boss, bossRead = boss ~= nil or nil, maxHealth = maxHealth, hits = hits})
    while #list > 1 and (#list > 10 or #json(list) > 10000) do list[#list] = nil end
    supplement("deaths", {list = list}, time(), activeSinks())
  end
  if C_DeathRecap and C_DeathRecap.GetRecapEvents then C_Timer.After(1, attempt) end
end

local function itemIDFromLink(link)
  return type(link) == "string" and tonumber(link:match("item:(%d+)")) or nil
end

local function collectPlayer()
  -- The API returns nil both for no rested experience and for a failed read. Rest state 2 is "normal", which means none.
  local rested = api(GetXPExhaustion)
  if type(rested) ~= "number" then rested = api(GetRestState) == 2 and 0 or nil end
  local name, realm = UnitFullName("player")
  local inst = { GetInstanceInfo() }
  local _, classFile = UnitClass("player")
  local _, raceFile
  if UnitRace then _, raceFile = UnitRace("player") end
  return {
    name = name, realm = (realm and realm ~= "") and realm or GetRealmName(), class = classFile,
    race = raceFile, faction = api(UnitFactionGroup, "player"),
    region = api(GetCurrentRegion),
    level = UnitLevel("player"), money = GetMoney(),
    zone = GetRealZoneText and GetRealZoneText() or nil,
    subzone = GetSubZoneText and GetSubZoneText() or nil,
    instance = { name = inst[1], type = inst[2], difficultyID = inst[3], difficulty = inst[4], instanceID = inst[8] },
    xp = UnitXP("player"), xpMax = UnitXPMax("player"), rested = rested,
  }
end

-- Player map position in map percent (0-100), on the zone map even inside caves.
-- Positions are not available inside instances; that is reported, not guessed.
local function collectPos()
  local zone, subzone = api(GetRealZoneText), api(GetSubZoneText)
  local instance, instanceType, _, _, _, _, _, instanceID = api(GetInstanceInfo)
  local inside = type(instanceType) == "string" and instanceType ~= "none" and instanceType ~= ""
  local mapID = api(C_Map and C_Map.GetBestMapForUnit, "player")
  if type(mapID) ~= "number" or api(issecretvalue, mapID) or mapID <= 0 then mapID = nil end
  local here = mapID and api(C_Map.GetMapInfo, mapID)
  local id, info = mapID, here
  -- Micro-dungeon or cave maps (mapType above Zone = 3): climb to the zone map so coordinates match quest data.
  for _ = 1, 8 do
    if not (info and info.mapType and info.mapType > 3 and info.parentMapID and info.parentMapID > 0) then break end
    id = info.parentMapID
    info = api(C_Map.GetMapInfo, id)
  end
  local p = id and api(C_Map.GetPlayerMapPosition, id, "player")
  local x, y
  if p then x, y = api(p.GetXY, p) end
  if not (id or isPlainString(zone) and zone ~= "" or inside and isPlainString(instance) and instance ~= "") then
    return nil, "location not ready"
  end
  local r = function(v)
    if type(v) == "number" and not api(issecretvalue, v) and v >= 0 and v <= 1 then return math.floor(v * 1000 + 0.5) / 10 end
  end
  return { mapID = id, map = info and info.name, x = r(x), y = r(y),
    instance = inside and instance or nil, instanceType = instanceType, instanceID = inside and instanceID or nil,
    localMap = id ~= mapID and here and here.name or nil,
    zone = isPlainString(zone) and zone ~= "" and zone or nil, subzone = isPlainString(subzone) and subzone ~= "" and subzone or nil }
end

local function boundedText(text, limit)
  if not isPlainString(text) or text == "" then return end
  local count = 0
  for offset in text:gmatch("()[%z\1-\127\194-\244]") do
    if count == limit then return text:sub(1, offset - 1) end
    count = count + 1
  end
  return text
end

local function questText(text)
  if type(text) == "string" and not text:lower():find("|hplayer:", 1, true) then
    return boundedText(text, 300)
  end
end

local function objectiveSummary(logIndex)
  local _, text = api(GetQuestLogQuestText, logIndex)
  return questText(text)
end

local function objectivesFor(questID, logIndex)
  local list = {}
  if C_QuestLog and C_QuestLog.GetQuestObjectives then
    local objs = C_QuestLog.GetQuestObjectives(questID)
    if type(objs) == "table" then
      for _, o in ipairs(objs) do
        list[#list + 1] = { objectiveText = o.type ~= "player" and questText(o.text) or nil, type = o.type,
          done = o.finished and true or false, have = o.numFulfilled, need = o.numRequired }
      end
      return list
    end
  end
  if GetNumQuestLeaderBoards and GetQuestLogLeaderBoard and logIndex then
    for i = 1, GetNumQuestLeaderBoards(logIndex) or 0 do
      local text, otype, finished = GetQuestLogLeaderBoard(i, logIndex)
      local have, need = (text or ""):match("(%d+)%s*/%s*(%d+)")
      list[#list + 1] = { objectiveText = otype ~= "player" and questText(text) or nil, type = otype,
        done = finished and true or false, have = tonumber(have), need = tonumber(need) }
    end
    return list
  end
  -- Neither API: the objectives are unknown. An empty list says that the quest has none.
end

local function collectQuests()
  local quests = {}
  local header
  if C_QuestLog and C_QuestLog.GetNumQuestLogEntries and C_QuestLog.GetInfo then
    for i = 1, C_QuestLog.GetNumQuestLogEntries() do
      local info = C_QuestLog.GetInfo(i)
      if info and info.isHeader then header = info.title
      elseif info and info.questID and info.questID > 0 and not info.isHidden then
        local id = info.questID
        quests[#quests + 1] = {
          id = id, title = info.title, level = info.level, zone = header,
          complete = frame.fetch("C_QuestLog.IsComplete", id),
          failed = frame.fetch("C_QuestLog.IsFailed", id),
          readyForTurnIn = C_QuestLog.ReadyForTurnIn and C_QuestLog.ReadyForTurnIn(id) or nil,
          objectives = objectivesFor(id, i), objectiveSummary = objectiveSummary(i),
        }
      end
    end
  elseif GetNumQuestLogEntries and GetQuestLogTitle then
    for i = 1, GetNumQuestLogEntries() do
      local title, level, _, isHeader, _, isComplete, _, id = GetQuestLogTitle(i)
      if isHeader then header = title
      elseif title and id then
        quests[#quests + 1] = { id = id, title = title, level = level, zone = header,
          complete = isComplete == 1, failed = isComplete == -1,
          objectives = objectivesFor(id, i), objectiveSummary = objectiveSummary(i) }
      end
    end
  else
    return nil, "no quest log API"
  end
  return { count = #quests, quests = quests }
end

local RIDING = { Riding = true, ["Tiger Riding"] = true, ["Horse Riding"] = true,
  ["Ram Riding"] = true, ["Mechanostrider Piloting"] = true, ["Wolf Riding"] = true,
  ["Raptor Riding"] = true, ["Kodo Riding"] = true, UndeadHorsemanship = true,
  ["骑术"] = true, ["骑乘"] = true, ["骑术：豹"] = true, ["豹骑术"] = true, ["虎骑术"] = true }

-- The rest of the game's Skills panel: weapon, defense, language and riding skills. They stay apart from the
-- professions, because everything that reads "skills" expects a profession list.
-- The third result is true when the panel lists a profession, even one that GetProfessions has not returned yet.
frame.professionLines = { [129] = true, [164] = true, [165] = true, [171] = true, [182] = true, [185] = true, [186] = true, [197] = true,
  [202] = true, [333] = true, [356] = true, [393] = true }
function frame.otherSkills(professions)
  local info = C_SkillInfo or {}
  local count = frame.number(api(info.GetNumSkillLines))
  if not count or type(info.GetSkillLineInfo) ~= "function" then return end
  local known, other, collapsed, header, listed = {}, {}, {}, nil, false
  for _, skill in ipairs(professions) do if skill.skillLine then known[skill.skillLine] = true end end
  for i = 1, math.min(count, 200) do
    local row = api(info.GetSkillLineInfo, i)
    if type(row) == "table" and isPlainString(row.name) then
      local id, rank = frame.number(row.skillID), frame.number(row.rank)
      if row.isHeader then
        header = row.name
        if row.isCollapsed then collapsed[#collapsed + 1] = row.name end
      elseif id and frame.professionLines[id] then listed = true
      -- Category 7 is class skills, which the panel hides. A child line belongs to a profession already sent.
      elseif id and rank and not known[id] and (row.parentSkillLineID or 0) == 0 and row.skillLineCategoryID ~= 7 then
        local bonus = frame.number(row.modifier)
        if id == 95 then bonus = frame.number((select(2, api(UnitDefenseSkill, "player")))) end
        other[#other + 1] = { name = row.name, rank = rank, max = frame.number(row.maxRank), skillLine = id, bonus = bonus, kind = header }
      end
    end
  end
  if other[1] or collapsed[1] or listed then return other, collapsed, listed end
end

local function collectSkills()
  local skills = {}
  if GetProfessions and GetProfessionInfo then
    for _, idx in pairs({ GetProfessions() }) do
      if idx then
        local name, _, rank, maxRank, _, _, skillLine, modifier = GetProfessionInfo(idx)
        skills[#skills + 1] = { name = name, rank = rank, max = maxRank, skillLine = skillLine, bonus = modifier, kind = "profession" }
      end
    end
  end
  local legacy = #skills == 0
  if GetNumSkillLines and GetSkillLineInfo then
    local header
    for i = 1, api(GetNumSkillLines) or 0 do
      local name, isHeader, _, rank, temp, modifier, maxRank = api(GetSkillLineInfo, i)
      if isHeader then header = name
      elseif name and (legacy or RIDING[name]) then
        skills[#skills + 1] = { name = name, rank = rank, max = maxRank, bonus = (modifier or temp) and (modifier or 0) + (temp or 0) or nil, kind = header }
      end
    end
  end
  local other, collapsed, listed = frame.otherSkills(skills)
  -- No profession can also mean that the client is still loading them. Only a second read half a minute later, with none
  -- in the Skills panel either, sends an empty list. Until then the list is left out.
  local none = #skills == 0 and GetProfessions and GetProfessionInfo and other and not listed
  if #skills == 0 and not other then return nil, "no skill API" end
  return { skills = (skills[1] or none and frame.professionsWaited) and skills or nil, other = other, collapsed = collapsed }
end

-- Reads the currently open profession window.
local function reagentCount(n)
  if type(n) == "number" and n > 0 and n == math.floor(n) then return n end
end

local crafting = {maxDuration = 30 * 86400}
function crafting.foreignWindow()
  local ui = C_TradeSkillUI or {}
  if api(IsTradeSkillLinked) or api(IsTradeSkillGuild) then return "linked" end
  if ui.IsTradeSkillLinked and ui.IsTradeSkillLinked() then return "linked" end
  if (ui.IsTradeSkillGuild and ui.IsTradeSkillGuild()) or (ui.IsTradeSkillGuildMember and ui.IsTradeSkillGuildMember()) then return "guild" end
  if ui.IsNPCCrafting and ui.IsNPCCrafting() then return "npc" end
end

-- Trade skill cooldowns are seconds left, not GetTime() timestamps. A
-- partially recharged recipe can already be used if it has a charge.
function crafting.trade(read, index)
  local seconds, _, charges, maximum = api(read, index)
  if api(issecretvalue, seconds) or api(issecretvalue, charges) or api(issecretvalue, maximum) then return end
  local charged = type(maximum) == "number" and maximum > 0 and type(charges) == "number" and charges > 0
  if charged then seconds = 0 end
  if type(seconds) == "number" and seconds >= 0 and seconds <= crafting.maxDuration then
    return math.ceil(seconds), charged
  end
end

-- One character per learned row. Never infer difficulty from a skill threshold.
crafting.colors = {optimal = "o", medium = "y", easy = "g", trivial = "t"}
function crafting.color(value)
  if type(value) == "string" then return crafting.colors[value:lower()] end
  local names = Enum and (Enum.TradeskillRelativeDifficulty or Enum.TradeSkillRelativeDifficulty)
  if type(value) ~= "number" or not names then return end
  if value == names.Optimal then return "o" end
  if value == names.Medium then return "y" end
  if value == names.Easy then return "g" end
  if value == names.Trivial then return "t" end
end

-- Match the exact ordered roster, even when two filtered views share a timestamp.
function crafting.check(data)
  local check = 0
  for _, r in ipairs(data.recipes) do
    local key = (r.id or 0) .. ":" .. (r.item or 0) .. ":" .. (r.name or "") .. "\n"
    for i = 1, #key do check = (check * 31 + key:byte(i)) % 2147483647 end
  end
  return check
end

-- What the profession window lists under "Requires" for one recipe: a station (0), a tool (1) or a place (2). Each distinct
-- requirement is kept once in names, and rows says which of them each recipe needs: "1.2,,3". An unreadable one is "?".
function crafting.requires(needs, id)
  local ui = C_TradeSkillUI
  local list = api(ui.GetRecipeRequirements, id)
  local out = {}
  if issecretvalue and issecretvalue(list) then list = nil end
  if type(list) ~= "table" then out = nil end
  for _, need in ipairs(out and list or {}) do
    local name, kind = type(need) == "table" and need.name, type(need) == "table" and need.type
    if issecretvalue and (issecretvalue(name) or issecretvalue(kind)) then name = nil end
    if type(name) ~= "string" or name == "" or #name > 120 or name:find("[%c|]") or (kind ~= 0 and kind ~= 1 and kind ~= 2) then
      out = nil
      break
    end
    local key = kind .. name
    if not needs.index[key] then
      needs.names[#needs.names + 1] = {kind, name}
      needs.index[key] = #needs.names
    end
    out[#out + 1] = needs.index[key]
  end
  needs.rows[#needs.rows + 1] = out and table.concat(out, ".") or "?"
end

function crafting.publishRecipes(data, colors)
  local previous = db.last and db.last.recipes
  local needs = crafting.needs
  crafting.needs = nil
  local listed = needs and needs.rows or ""
  local refresh = colors ~= crafting.lastColors or listed ~= crafting.lastNeeds or (previous and time() - previous.t >= 3600)
  local at = emit("recipes", data, refresh)
  if not at then return end
  crafting.lastColors, crafting.lastNeeds = colors, listed
  chardb.recipeSaves = chardb.recipeSaves or {}
  chardb.recipeSaves[data.profession] = {t = at, colors = colors, needs = needs}
  crafting.replayed[data.profession] = true
  crafting.publishColors(data, colors, at, needs)
end

function crafting.publishColors(data, colors, at, needs)
  if colors and (needs or colors:find("[oygt]")) and #colors <= 4096 then
    local extra = {profession = data.profession, rank = data.rank, colors = colors, check = crafting.check(data), needs = needs}
    -- The colors always fit. Never lose them to a long list of requirements.
    if needs and #json(needs) > 3000 then extra.needs = nil end
    supplement("recipeColors", extra, at, {"clog"})
  end
end

-- General.log starts again with each game launch and the account save keeps only the last window read.
-- A list read while no helper followed this character would be lost, so each login sends every saved
-- list once, with its own capture time. Only for professions the character still has.
crafting.replayed = {}
function crafting.replay(skills)
  for _, s in ipairs(skills) do
    for name, data in pairs(s.kind == "profession" and s.skillLine and chardb.recipes or {}) do
      if not crafting.replayed[name] and type(data) == "table" and data.skillLine == s.skillLine and #(data.recipes or {}) > 0 then
        crafting.replayed[name] = true
        local ok, body = pcall(json, data)
        local save = chardb.recipeSaves and chardb.recipeSaves[name]
        local last = db.last and db.last.recipes
        -- Addons up to 0.4.59 kept no time. Date those lists from the first release, so any dated copy wins.
        local at = save and save.t or ok and last and last.owner == characterKey() and last.body == body and last.t
          or math.min(1796448664, time())
        if ok then
          publish("recipes", body, at, activeSinks())
          crafting.publishColors(data, save and save.colors, at, save and save.needs)
        end
      end
    end
  end
end

-- Classic Enchanting can use a separate Craft window. Pet training entries
-- such as "available" are not learned profession recipes with a difficulty.
function crafting.craftRecipes()
  local profession, rank, maxRank = api(GetCraftDisplaySkillLine)
  if not profession or profession == "" then profession = api(GetCraftName) end
  if not profession or profession == "" then return nil, "no open craft" end
  local recipes, colors = {}, {}
  for i = 1, api(GetNumCrafts) or 0 do
    local name, _, kind = api(GetCraftInfo, i)
    local color = crafting.color(kind)
    if name and color then
      local link = api(GetCraftRecipeLink, i) or api(GetCraftSpellLink, i) or ""
      local id = tonumber(link:match("enchant:(%d+)") or link:match("spell:(%d+)"))
      local r = {name = name, id = id, item = itemIDFromLink(api(GetCraftItemLink, i)), mats = {}}
      r.min, r.max = api(GetCraftNumMade, i)
      for j = 1, api(GetCraftNumReagents, i) or 0 do
        local _, _, count = api(GetCraftReagentInfo, i, j)
        local item = itemIDFromLink(api(GetCraftReagentItemLink, i, j))
        r.mats[j] = {item or 0, reagentCount(count) or 0}
      end
      recipes[#recipes + 1], colors[#colors + 1] = r, color
    end
  end
  if #recipes == 0 then return nil, "no learned crafts" end
  return {profession = profession, rank = rank, max = maxRank, count = #recipes, recipes = recipes}, table.concat(colors)
end

-- In combat the client can hide values. One hidden value anywhere makes the whole read fail.
local function shown(value)
  if issecretvalue and issecretvalue(value) then error("hidden", 0) end
  if type(value) == "table" then for _, part in pairs(value) do shown(part) end end
  return value
end

local function collectRecipes()
  local ui = C_TradeSkillUI
  local read = api(InCombatLockdown) and shown or function(value) return value end
  local profession, rank, maxRank, skillLine
  local recipes, listed, readable = {}, {}, false
  local foreign = crafting.foreignWindow()
  if foreign then return nil, foreign end
  if crafting.craftOpen then return crafting.craftRecipes() end
  local colors, visible = {}, nil
  local needs = ui and ui.GetRecipeRequirements and {names = {}, rows = {}, index = {}}
  if ui and ui.GetAllRecipeIDs and ui.GetRecipeInfo then
    local base = ui.GetBaseProfessionInfo and read(ui.GetBaseProfessionInfo())
    if type(base) == "table" then
      profession, rank, maxRank, skillLine = base.professionName, base.skillLevel, base.maxSkillLevel, base.professionID
    end
    -- Blizzard's own window skips updates while the client swaps the list between professions.
    if api(ui.IsDataSourceChanging) == true then return nil, "loading" end
    local ids = shown(ui.GetAllRecipeIDs())
    if not ids then return nil, "no recipe list" end
    readable = #ids > 0
    local partial = false
    for _, rid in ipairs(ids) do
      listed[rid] = true
      local info = read(ui.GetRecipeInfo(rid))
      partial = partial or not info
      if not info or type(info.learned) ~= "boolean" then readable = false end
      if info and info.learned then
        local color = crafting.color(info.relativeDifficulty) or crafting.color(info.skillType)
        if not color and not visible and GetTradeSkillRecipeLink and GetTradeSkillInfo then
          visible = {}
          for i = 1, api(GetNumTradeSkills) or 0 do
            local _, kind = api(GetTradeSkillInfo, i)
            local id = tonumber((api(GetTradeSkillRecipeLink, i) or ""):match("enchant:(%d+)"))
            if id then visible[id] = crafting.color(kind) end
          end
        end
        colors[#recipes + 1] = color or (visible and visible[rid]) or "?"
        local r = { id = rid, name = info.name, mats = {} }
        local sch = ui.GetRecipeSchematic and read(ui.GetRecipeSchematic(rid, false))
        -- Every required reagent is kept; an unreadable count is sent as 0 (unknown), never dropped or guessed.
        local mats, exact = {}, true
        if type(sch) == "table" then
          r.item, r.min, r.max = sch.outputItemID, sch.quantityMin, sch.quantityMax
          for _, slot in ipairs(sch.reagentSlotSchematics or {}) do
            local c = slot.reagents and slot.reagents[1]
            if not slot.optional and c and c.itemID then
              local n = reagentCount(slot.quantityRequired)
              mats[#mats + 1] = { c.itemID, n or 0 }
              exact = exact and n ~= nil
            end
          end
        end
        r.mats = mats
        if (#mats == 0 or not exact) and ui.GetRecipeNumReagents and ui.GetRecipeReagentInfo and ui.GetRecipeReagentItemLink then
          local alt, altExact = {}, true
          for i = 1, ui.GetRecipeNumReagents(rid) or 0 do
            local _, _, qty = ui.GetRecipeReagentInfo(rid, i)
            local id = itemIDFromLink(ui.GetRecipeReagentItemLink(rid, i))
            local n = reagentCount(qty)
            if id then alt[#alt + 1] = { id, n or 0 } end
            altExact = altExact and id ~= nil and n ~= nil
          end
          if #alt > 0 and (altExact or #mats == 0) then r.mats = alt end
        end
        if not r.item and ui.GetRecipeItemLink then r.item = itemIDFromLink(ui.GetRecipeItemLink(rid)) end
        if not r.min and ui.GetRecipeNumItemsProduced then r.min, r.max = ui.GetRecipeNumItemsProduced(rid) end
        recipes[#recipes + 1] = r
        if needs then crafting.requires(needs, rid) end
      end
    end
    -- "None learned" needs an answer for every recipe.
    if crafting.visit then crafting.visit.ids, crafting.visit.learned = #ids, (recipes[1] or readable) and #recipes or nil end
    -- Wait for the rest of the list, but never let one unreadable recipe hide the others.
    if partial and #recipes > 0 and (crafting.emptyReads or 0) < 3 then return nil, "loading" end
  elseif GetNumTradeSkills and GetTradeSkillInfo then
    if GetTradeSkillLine then profession, rank, maxRank = GetTradeSkillLine() end
    for i = 1, GetNumTradeSkills() or 0 do
      local name, kind = GetTradeSkillInfo(i)
      if name and kind ~= "header" and kind ~= "subheader" then
        colors[#recipes + 1] = crafting.color(kind) or "?"
        local r = { name = name, item = itemIDFromLink(api(GetTradeSkillItemLink, i)), mats = {} }
        r.min, r.max = api(GetTradeSkillNumMade, i)
        for n = 1, GetTradeSkillNumReagents(i) or 0 do
          local _, _, count = GetTradeSkillReagentInfo(i, n)
          local id = itemIDFromLink(GetTradeSkillReagentItemLink(i, n))
          r.mats[#r.mats + 1] = { id or 0, reagentCount(count) or 0 }
        end
        r.id = GetTradeSkillRecipeLink and tonumber((GetTradeSkillRecipeLink(i) or ""):match("enchant:(%d+)")) or nil
        recipes[#recipes + 1] = r
      end
    end
  else
    return nil, "no trade skill API"
  end
  if not profession or profession == "" then return nil, "no open profession" end
  local data = { profession = profession, rank = rank, max = maxRank, skillLine = skillLine, count = #recipes, recipes = recipes }
  read(data)
  -- Legacy APIs expose visible rows only. They never establish cooldown ownership.
  if skillLine then crafting.roster(data, listed, readable) end
  -- A window can open before its list loads, and a gathering journal has no recipes. Neither is a recipe list.
  if #recipes == 0 then return nil, "no learned recipes" end
  -- A list without one requirement is an answer too: nothing here needs a station.
  local listing = needs and #needs.rows == #recipes and table.concat(needs.rows, ",")
  -- Without one readable requirement, an unreadable row would leave an empty list that looks like "nothing needed".
  crafting.needs = listing and (needs.names[1] or not listing:find("?", 1, true)) and {names = needs.names, rows = listing} or nil
  return data, table.concat(colors)
end

local function containerSlots(bag)
  if C_Container and C_Container.GetContainerNumSlots then return C_Container.GetContainerNumSlots(bag) end
  return GetContainerNumSlots and GetContainerNumSlots(bag) or 0
end

local ItemInfo = (C_Item and C_Item.GetItemInfo) or GetItemInfo or function() end
local DetailedItemLevel = (C_Item and C_Item.GetDetailedItemLevelInfo) or GetDetailedItemLevelInfo
local ItemStats = (C_Item and C_Item.GetItemStats) or GetItemStats
local ItemSetInfo = (C_Item and C_Item.GetItemSetInfo) or GetItemSetInfo
local RESISTANCE_STATS = { ["0"] = "armor", ["1"] = "holy_resistance", ["2"] = "fire_resistance",
  ["3"] = "nature_resistance", ["4"] = "frost_resistance", ["5"] = "shadow_resistance", ["6"] = "arcane_resistance" }

local function itemNumber(value, low, high)
  if type(value) ~= "number" or (issecretvalue and api(issecretvalue, value)) then return end
  if value > low and value < high then return value end
end

-- A readable number, or nil. A value the game hides is never replaced by zero.
function frame.number(value, digits)
  value = itemNumber(value, -math.huge, math.huge)
  if value and digits then return math.floor(value * 10 ^ digits + 0.5) / 10 ^ digits end
  return value
end

-- Removes every value the game hides, and tables left empty by that.
function frame.readable(data)
  for key, value in pairs(data) do
    if issecretvalue and api(issecretvalue, value) then data[key] = nil
    elseif type(value) == "table" and next(value) ~= nil and not next(frame.readable(value)) then data[key] = nil end
  end
  return data
end

-- Group status, own view only: party or raid, size, whether the player leads, the player's role,
-- and each other member's class and level. Never names, GUIDs or anything else identifying them.
-- On China realms nothing at all about the other members.
local function collectGroup()
  local count = itemNumber((api(GetNumGroupMembers)), -1, 41)
  if not count then return nil end
  if count == 0 then return { inGroup = false } end
  local raid = api(IsInRaid) == true
  local members = {}
  for i = 1, frame.china and 0 or raid and math.min(count, 40) or math.min(count - 1, 4) do
    local unit = (raid and "raid" or "party") .. i
    if not (raid and api(UnitIsUnit, unit, "player")) then
      local _, class = api(UnitClass, unit)
      class = isPlainString(class) and class:match("^%u+$") or nil
      local level = itemNumber((api(UnitLevel, unit)), 0, 1000)
      if class or level then members[#members + 1] = { class = class, level = level } end
    end
  end
  -- Sorted so a roster reshuffle alone writes nothing, and no slot order hints at who is who.
  table.sort(members, function(a, b)
    if (a.class or "") ~= (b.class or "") then return (a.class or "") < (b.class or "") end
    return (a.level or 0) > (b.level or 0)
  end)
  local role = api(UnitGroupRolesAssigned, "player")
  return { inGroup = true, kind = raid and "raid" or "party", size = count, leader = api(UnitIsGroupLeader, "player") == true,
    role = (role == "TANK" or role == "HEALER" or role == "DAMAGER") and role or nil, members = members[1] and members or nil }
end

-- What the client's own stats function returns for an item, and the global name of each stat.
function frame.itemStats(link)
  local stats, keys, observed = {}, {}, api(ItemStats, link)
  for key, value in pairs(type(observed) == "table" and observed or {}) do
    if type(key) == "string" then
      local stat = key:match("^ITEM_MOD_([A-Z0-9_]+)_SHORT$")
      stat = stat and stat:lower() or RESISTANCE_STATS[key:match("^RESISTANCE(%d)_NAME$")]
      if stat and #stat <= 40 and itemNumber(value, -1e6, 1e6) and value ~= 0 then stats[stat], keys[stat] = value, key end
    end
  end
  return stats, keys
end

function frame.readItemDetail(link, id, gearOnly)
  local name, _, quality, baseLevel, _, _, _, _, equipLoc, _, _, classID, subclass, _, _, setID = api(ItemInfo, link or id)
  if gearOnly and (type(equipLoc) ~= "string" or not equipLoc:match("^INVTYPE_") or equipLoc == "INVTYPE_NON_EQUIP"
      or equipLoc == "INVTYPE_BAG" or equipLoc == "INVTYPE_QUIVER" or equipLoc == "INVTYPE_AMMO") then return nil, equipLoc end
  local detail = {
    name = boundedText(name, 160),
    itemLevel = itemNumber((api(DetailedItemLevel, link or id)), 0, 10000) or itemNumber(baseLevel, 0, 10000),
    quality = not gearOnly and itemNumber(quality, -1, 9) or nil, -- worn items only, to keep bag records small
  }
  if itemNumber(setID, 0, 1e9) then
    detail.setID = setID
    detail.setName = boundedText((api(ItemSetInfo, setID)), 100)
  end
  if type(link) == "string" then
    detail.displayName = boundedText(link:match("|h%[(.-)%]|h"), 160)
    -- Empty enchant and gem fields are significant in the signed suffix position.
    local suffix = tonumber(link:match("item:%d+:[^:|]*:[^:|]*:[^:|]*:[^:|]*:[^:|]*:(%-?%d+)[:|]"))
    if suffix and suffix ~= 0 then
      detail.suffixID = suffix
      local base, full = boundedText((api(ItemInfo, id)), 160), detail.displayName
      if base and full and #full > #base then
        if full:sub(1, #base + 1) == base .. " " then
          detail.suffixName = boundedText(full:sub(#base + 2), 80)
        elseif full:sub(-#base) == base then
          local prefix = full:sub(1, #full - #base)
          if prefix:match("%s$") or prefix:sub(-3) == "的" then
            detail.suffixName = boundedText(prefix:gsub("%s+$", ""), 80)
          end
        end
      end
    end
    local stats = frame.itemStats(link)
    if next(stats) then detail.stats = stats end
  end
  detail.name = detail.name or detail.displayName
  return detail, equipLoc, classID, subclass
end

-- The same link always describes the same item, so a full bag is not looked up again after every corpse.
-- An answer is kept only once the client has loaded the item.
frame.itemCache, frame.itemCacheSize = {}, 0
local function itemDetail(link, id, gearOnly)
  local key = isPlainString(link) and (gearOnly and "g" or "w") .. link
  local known = key and frame.itemCache[key]
  if not known then
    local detail, equipLoc, classID, subclass = frame.readItemDetail(link, id, gearOnly)
    local loaded = key and api(ItemInfo, link) and equipLoc
      and (not detail or detail.itemLevel and detail.stats and (not detail.setID or detail.setName))
    if not loaded then return detail, equipLoc, classID, subclass end
    if frame.itemCacheSize >= 1000 then frame.itemCache, frame.itemCacheSize = {}, 0 end
    known = { detail or false, equipLoc, classID, subclass }
    frame.itemCache[key], frame.itemCacheSize = known, frame.itemCacheSize + 1
  end
  if not known[1] then return end
  local copy = {} -- callers add durability and the slot
  for field, value in pairs(known[1]) do copy[field] = value end
  return copy, known[2], known[3], known[4]
end

local function containerItem(bag, slot, strict)
  if C_Container and C_Container.GetContainerItemInfo then
    local info = C_Container.GetContainerItemInfo(bag, slot)
    if info then return info.itemID, info.stackCount, info.hyperlink, true end
    return nil
  end
  if strict then
    -- Let the collector's pcall handle a missing or failing reader, just like C_Container.
    local icon, count, _, _, _, _, link, _, _, id = GetContainerItemInfo(bag, slot)
    return id or itemIDFromLink(link), count, link, icon or link
  end
  local _, count, _, _, _, _, link, _, _, id = api(GetContainerItemInfo, bag, slot)
  return id or itemIDFromLink(link), count, link
end

-- An item link can name the player who crafted the item. Nothing here reads that, so it is never saved.
function frame.withoutMaker(link) return (link:gsub("Player%-[^:|]*", "")) end

local containerUse = {names = {}, bankNames = {}, layouts = {}} -- bag and bank item names and slots read so far

local function countBags(list, includeGear, previousNames, bankSizes)
  local counts, links, names = {}, {}, {}
  local layout, readable = {}, true
  for _, bag in ipairs(list) do
    local size, occupied = bankSizes and bankSizes[bag] or containerSlots(bag) or 0, 0
    local cells, last = {}, 0
    for slot = 1, size do
      local id, count, link, present = containerItem(bag, slot, bankSizes)
      if bankSizes then
        if present and not id then return nil end
        if id and (not itemNumber(id, 0, math.huge) or id % 1 ~= 0) then return nil end
        if count ~= nil and (not itemNumber(count, 0, math.huge) or count % 1 ~= 0) then return nil end
        if id then occupied = occupied + 1 end
      end
      if id then counts[id] = (counts[id] or 0) + (count or 1) end
      cells[slot] = ""
      if id or present then
        local amount = itemNumber(count or 1, 0, 1e9)
        if itemNumber(id, 0, 1e9) and id % 1 == 0 and amount and amount % 1 == 0 then
          cells[slot], last = amount > 1 and id .. "x" .. amount or tostring(id), slot
        else readable = false end
      end
      if previousNames and id and not names[id] then
        names[id] = previousNames[id]
          or boundedText((api(C_Item and C_Item.GetItemNameByID, id)), 100)
          or boundedText((api(ItemInfo, id)), 100)
          or (isPlainString(link) and boundedText(link:match("|h%[(.-)%]|h"), 100)) or false
      end
      if includeGear and id and type(link) == "string" and #link <= 512 then
        local row = links[link]
        if row then row[2] = row[2] + (count or 1) else links[link] = {id, count or 1} end
      end
    end
    if size > 0 then layout[#layout + 1] = bag .. ":" .. table.concat(cells, ",", 1, last) end
    if bankSizes and size > 0 then
      local free = C_Container and C_Container.GetContainerNumFreeSlots or GetContainerNumFreeSlots
      if free and free(bag) ~= size - occupied then return nil end
    end
  end
  local out = {}
  for id, n in pairs(counts) do out[#out + 1] = { id, n } end
  table.sort(out, function(a, b) return a[1] < b[1] end)
  local ordered, gear, kept = {}, {}, {}
  for link in pairs(links) do ordered[#ordered + 1] = link end
  table.sort(ordered)
  for _, link in ipairs(ordered) do
    local row = links[link]
    local detail, loc = itemDetail(link, row[1], true)
    if detail then
      detail.equipLoc = loc
      row[3] = detail
      gear[#gear + 1], kept[#kept + 1] = row, frame.withoutMaker(link)
    end
  end
  if bankSizes then frame.bankLinks = kept end
  return out, #gear > 0 and gear or nil, names, readable and layout[1] and table.concat(layout, ";") or nil
end

-- Container IDs differ by client. Forever puts a reagent bag after the four bags and keeps the bank in
-- numbered character bank tabs; Classic Era has the bank container plus NUM_BANKBAGSLOTS bank bags.
local function containerLists()
  local index = Enum and Enum.BagIndex or {}
  local bags, seen = {}, {}
  local function add(list, id)
    if type(id) == "number" and not seen[id] then seen[id] = true; list[#list + 1] = id end
  end
  add(bags, index.Backpack or BACKPACK_CONTAINER or 0)
  for i = 1, 4 do add(bags, index["Bag_" .. i] or i) end
  local tabbed = index.CharacterBankTab_1 or index.ReagentBag or select(4, api(GetBuildInfo)) == 16001
  if tabbed then add(bags, index.ReagentBag or 5) end
  local bank = {}
  if index.CharacterBankTab_1 then
    for key, id in pairs(index) do
      if type(key) == "string" and key:match("^CharacterBankTab_%d+$") then add(bank, id) end
    end
    table.sort(bank)
  elseif tabbed then
    -- If the tab enum is unavailable, use Forever's nine tabs, never Era's bank bag 5.
    for b = 6, 14 do add(bank, b) end
  else
    add(bank, index.Bank or BANK_CONTAINER or -1)
    local first = (NUM_BAG_SLOTS or 4) + 1
    for b = first, first + (NUM_BANKBAGSLOTS or 7) - 1 do add(bank, b) end
  end
  return bags, bank, tabbed
end

-- Size and use of each open container: {container, size, used, bag item, bag family}. Bag item 0 and
-- family -1 mean unknown. Any unreadable container leaves out the whole list, never a partial total.
function containerUse.item(slot)
  local id = slot and itemNumber((api(GetInventoryItemID, "player", slot)), 0, 2147483648)
  if not id then return 0 end
  local class = select(6, api(C_Item and C_Item.GetItemInfoInstant, id))
  return (class == nil or class == 1 or class == 11) and id or 0 -- Container or Quiver
end
function containerUse.worn(bag)
  return containerUse.item(api(C_Container and C_Container.ContainerIDToInventoryID or ContainerIDToInventoryID, bag))
end
function containerUse.rows(list, itemOf)
  local free = C_Container and C_Container.GetContainerNumFreeSlots or GetContainerNumFreeSlots
  if not free then return nil end
  local rows = {}
  for i, bag in ipairs(list) do
    local size = itemNumber((api(containerSlots, bag)), -1, 1000)
    local item = i > 1 and itemOf(bag) or 0 -- the first container is built in
    if not size or size == 0 and item > 0 then return nil end
    if size > 0 then
      local open, family = api(free, bag)
      open = itemNumber(open, -1, size + 1)
      if not open then return nil end
      rows[#rows + 1] = { bag, size, size - open, item, itemNumber(family, -1, 2147483648) or -1 }
    end
  end
  return rows[1] and rows or nil
end
-- One name per distinct item ID, the bags themselves included. False marks a name the client has not loaded yet.
function containerUse.named(key, names, slots)
  for _, row in ipairs(slots or {}) do
    local id = row[4]
    if id > 0 and not names[id] then names[id] = containerUse[key][id] or boundedText((api(ItemInfo, id)), 100) or false end
  end
  containerUse[key] = names
  local out = {}
  for id, name in pairs(names) do if name then out[tostring(id)] = name end end
  return next(out) and out or nil
end

-- Which slot holds what, as "container:item,itemxcount,,item;container:..." in slot order. An empty cell is an empty
-- slot, and the empty slots at the end are left out. Sorting changes it without changing any total, so it is not part
-- of the bags record. The 15-second ticker sends it once the contents have settled, at most every five minutes and out
-- of combat, and logout sends the last one.
function containerUse.arranged(kind, text)
  local row = containerUse.layouts[kind] or {}
  containerUse.layouts[kind] = row
  if not text or text == row.text then return end
  row.text, row.at = text, time()
  row.since = row.since or row.at
end
function frame.sendLayouts(leaving)
  if api(InCombatLockdown) and not leaving then return end
  local now = time()
  for _, kind in ipairs({ "bagLayout", "bankLayout" }) do
    local row = containerUse.layouts[kind]
    if row and row.text == row.sent then row.since = nil
    elseif row then
      -- A PC clock that was set back must not hold the record.
      local due = not row.sentAt or now - row.sentAt >= 300 or now < row.sentAt
      local settled = now - row.at >= 10 or now - row.since >= 60 or now < row.at
      if leaving or due and settled then
        row.sent, row.sentAt, row.since = row.text, now, nil
        supplement(kind, { slots = row.text }, row.at, activeSinks())
      end
    end
  end
end

local function collectBags()
  if not ((C_Container and C_Container.GetContainerNumSlots) or GetContainerNumSlots)
    or not ((C_Container and C_Container.GetContainerItemInfo) or GetContainerItemInfo) then
    return nil, "no bag API"
  end
  -- An initialized backpack has slots even when every slot is empty.
  if (containerSlots(0) or 0) <= 0 then return nil, "backpack not initialized" end
  local list = containerLists()
  -- The key ring is no bag: it counts for items and places, never for free slots.
  local held, ring = { unpack(list) }, Enum and Enum.BagIndex and Enum.BagIndex.Keyring or KEYRING_CONTAINER
  -- A client that refuses this container must not lose the bags.
  if type(ring) == "number" and ring < 0 and (itemNumber((api(containerSlots, ring)), 0, 200) or 0) > 0 and pcall(containerItem, ring, 1) then
    held[#held + 1] = ring
  end
  local items, gear, names, layout = countBags(held, true, containerUse.names)
  containerUse.arranged("bagLayout", layout)
  local slots = containerUse.rows(list, containerUse.worn)
  local itemNames = containerUse.named("names", names, slots)
  local slot = INVSLOT_AMMO or 0
  local uses = api(UnitUsesAmmo, "player")
  local id = api(GetInventoryItemID, "player", slot) or itemIDFromLink(api(GetInventoryItemLink, "player", slot))
  local ammo
  if type(id) == "number" and id > 0 then
    local count = 0
    for _, row in ipairs(items) do if row[1] == id then count = row[2]; break end end
    ammo = { id = id, count = count, usesAmmo = uses }
  elseif uses ~= nil then
    ammo = { usesAmmo = uses }
  end
  return { money = GetMoney(), items = items, ammo = ammo, gear = gear, slots = slots, itemNames = itemNames }
end

local bankOpen, bankRetries = false, 0
local function vacantBankBag(kind, index)
  -- Forever's first tab is the built-in bank. The remaining purchased slots can be unequipped.
  if not (kind and C_Bank and C_Bank.ShouldUsePlayerBagsInBank and C_Bank.ShouldUsePlayerBagsInBank()) then return false end
  local parent = Enum.BagIndex and Enum.BagIndex.Characterbanktab
  if parent and ItemLocation and C_Item and C_Item.DoesItemExist then
    return C_Item.DoesItemExist(ItemLocation:CreateFromBagAndSlot(parent, index)) == false
  end
  -- Same one-based inventory slot conversion as BankItemButtonBagMixin:BagInventorySlot().
  local slot = C_Bank.BankBagTypeAndIDToInvSlot and C_Bank.BankBagTypeAndIDToInvSlot(kind, index)
  return slot and GetInventoryItemID and GetInventoryItemID("player", slot + 1) == nil
end

local function collectBank()
  if not bankOpen then return end
  local _, list, tabbed = containerLists()
  local kind = Enum and Enum.BankType and Enum.BankType.Character
  local base, required = list[1], nil
  if tabbed and kind and C_Bank then
    if C_Bank.CanViewBank and not C_Bank.CanViewBank(kind) then return end
    if C_Bank.FetchNumPurchasedBankTabs then
      required = C_Bank.FetchNumPurchasedBankTabs(kind)
      if not itemNumber(required, 0, #list + 1) or required % 1 ~= 0 then return end
    end
    if C_Bank.FetchPurchasedBankTabIDs then
      local purchased = C_Bank.FetchPurchasedBankTabIDs(kind)
      if type(purchased) ~= "table" or #purchased == 0 or required and #purchased ~= required then return end
      local allowed = {}
      for _, id in ipairs(list) do allowed[id] = true end
      for i = 1, #purchased do
        local id = purchased[i]
        if not allowed[id] then return end
        allowed[id] = nil
      end
      if allowed[base] then return end
      list, required = purchased, #purchased
    end
  end
  local sizes, total, loaded = {}, 0, 0
  for i, bag in ipairs(list) do
    local size = containerSlots(bag)
    if not itemNumber(size, -1, math.huge) or size % 1 ~= 0 then return end
    if size > 0 then
      loaded = loaded + 1
    elseif bag == base or required and i <= required and not vacantBankBag(kind, bag - base + 1) then
      return
    end
    sizes[bag], total = size, total + size
  end
  -- Without purchase APIs, a missing container is ambiguous. A smaller equipped bag is still readable.
  if total == 0 or tabbed and not required and loaded < (chardb.bankTabCount or 0) then return end
  local items, gear, names, layout = countBags(list, true, containerUse.bankNames, sizes)
  if not items then return end
  -- Nil item info alone cannot distinguish a free slot from an item that hasn't loaded.
  if #items == 0 and not (C_Container and C_Container.GetContainerNumFreeSlots or GetContainerNumFreeSlots) then return end
  if tabbed then chardb.bankTabCount = loaded end
  -- The bank is closed at the auction house. Its gear is compared from these links.
  chardb.bankGear = frame.bankLinks
  containerUse.arranged("bankLayout", layout)
  local slots = containerUse.rows(list, function(bag)
    if not tabbed then return containerUse.worn(bag) end
    -- Same one-based conversion as vacantBankBag.
    local slot = kind and itemNumber((api(C_Bank and C_Bank.BankBagTypeAndIDToInvSlot, kind, bag - base + 1)), 0, 1000)
    return containerUse.item(slot and slot + 1)
  end)
  local itemNames = containerUse.named("bankNames", names, slots)
  for _, row in ipairs(gear or {}) do
    if itemNames and row[3].name then itemNames[tostring(row[1])] = nil end -- its gear row has the name
  end
  return { items = items, gear = gear, slots = slots, itemNames = itemNames and next(itemNames) and itemNames or nil, emptySlots = #items == 0 and total or nil }
end

-- The client loads the selected tab. Never select or query a tab ourselves.
-- A failed slot read aborts the whole tab, including when an API throws.
do
  local guildBank = {}
  function guildBank.items(tab)
    local items = {}
    for slot = 1, 98 do -- Blizzard_GuildBankUI MAX_GUILDBANK_SLOTS_PER_TAB
      local texture, count = GetGuildBankItemInfo(tab, slot)
      local link = GetGuildBankItemLink(tab, slot)
      if texture or link or (count and count ~= 0) then
        local id = itemIDFromLink(link)
        if not itemNumber(id, 0, 2147483648) or not itemNumber(count, 0, 2147483648) or count % 1 ~= 0 then return end
        items[#items + 1] = {id, count, slot}
      end
    end
    return items
  end

  function guildBank.read(loaded, retry)
    if not guildBank.open or not (GetGuildInfo and GetNumGuildBankTabs and GetGuildBankTabInfo
      and GetCurrentGuildBankTab and GetGuildBankItemInfo and GetGuildBankItemLink) then return end
    if C_GuildBank and C_GuildBank.IsGuildBankEnabled and not C_GuildBank.IsGuildBankEnabled() then return end
    local guild, total, current = GetGuildInfo("player"), GetNumGuildBankTabs(), GetCurrentGuildBankTab()
    if not isPlainString(guild) or guild == "" or #guild > 128 or not itemNumber(total, 0, 9) or total % 1 ~= 0 then return end
    if retry and (retry.guild ~= guild or retry.index ~= current) then return end
    local previous = guildBank.guild == guild and guildBank.tabs or {}
    local tabs, byIndex, visible = {}, {}, 0
    for index = 1, total do
      local name, _, canView = GetGuildBankTabInfo(index)
      if name == nil and canView == nil then return end -- tab metadata has not loaded
      if canView == true or canView == 1 then
        visible = visible + 1
        if not isPlainString(name) or #name > 128 then return end
        local tab = previous[index]
        if tab and tab.name ~= name then tab = nil end
        if index == current and (loaded or retry or not tab) then
          local items = guildBank.items(index)
          -- An all-nil frame on open can precede the initial slot notification.
          if items and (loaded or #items > 0) then
            tab = {index = index, name = name, at = time(), items = items}
          elseif not items and not retry and C_Timer and C_Timer.After then
            -- Links can arrive after the slot notification. Retry once on the same open tab.
            local request = {guild = guild, index = index}
            guildBank.retry = request
            C_Timer.After(0.5, function()
              if guildBank.retry ~= request then return end
              guildBank.retry = nil
              pcall(guildBank.read, false, request)
            end)
          end
        end
        if tab then byIndex[index], tabs[#tabs + 1] = tab, tab end
      end
    end
    -- Drop revoked tabs immediately. An empty list of tabs means unknown stock.
    if #tabs == 0 and not next(previous) and visible > 0 then return end
    guildBank.guild, guildBank.tabs = guild, byIndex
    emit("guildbank", {guild = guild, viewableTabs = visible, tabs = tabs})
  end

  function frame.guildBankEvent(event, interaction)
    if event:find("INTERACTION") and not (interaction and Enum and Enum.PlayerInteractionType
      and interaction == Enum.PlayerInteractionType.GuildBanker) then return end
    guildBank.retry = nil
    if event == "GUILDBANKBAGSLOTS_CHANGED" or event == "GUILDBANK_UPDATE_TABS" then
      guildBank.read(event == "GUILDBANKBAGSLOTS_CHANGED")
      return
    end
    guildBank.open = event == "GUILDBANKFRAME_OPENED" or event == "PLAYER_INTERACTION_MANAGER_FRAME_SHOW"
    if guildBank.open then guildBank.read(false)
    else guildBank.guild, guildBank.tabs = nil, nil end
  end
end

local function collectLockouts()
  if not GetNumSavedInstances then return nil, "no lockout API" end
  local out, count = {}, frame.number(frame.fetch("GetNumSavedInstances"))
  -- The count is also 0 until the server has answered RequestRaidInfo.
  if not count or count == 0 and not frame.lockoutsAnswered then return nil, "unsure" end
  for i = 1, count do
    local name, id, reset, diff, locked, _, _, isRaid, maxPlayers, diffName, numEnc, encProgress = GetSavedInstanceInfo(i)
    if locked then out[#out + 1] = { name = name, resetIn = reset, difficulty = diffName, raid = isRaid, bosses = numEnc, killed = encProgress } end
  end
  return { lockouts = out }
end

-- Reputation as the reputation panel shows it. Collapsed headers are reported, not expanded:
-- expanding would change the player's UI state.
-- Remembers which group each faction is in, for the day that group is collapsed.
function frame.rememberFactions(data)
  chardb.factions = chardb.factions or {}
  for _, row in ipairs(data.factions) do if row.id and row.group then chardb.factions[row.id] = { row.group, row.groupID } end end
end
local function collectRep()
  local out, collapsed = {}, {}
  local modern = C_Reputation and C_Reputation.GetNumFactions and C_Reputation.GetFactionDataByIndex
  local n = modern and C_Reputation.GetNumFactions() or (GetNumFactions and GetNumFactions())
  if not n then return nil, "no reputation API" end
  local header, headerID
  local flags, listed = modern and { atWar = {}, accountWide = {} } or nil, {}
  if flags and type(C_Reputation.IsFactionActive) == "function" then flags.inactive = {} end
  local function flag(kind, id, value) if flags and flags[kind] and id and value then flags[kind][#flags[kind] + 1] = id end end
  for i = 1, n do
    local name, standing, lo, hi, value, isHeader, isCollapsed, hasRep, id
    if modern then
      local f = C_Reputation.GetFactionDataByIndex(i) or {}
      name, standing, lo, hi, value = f.name, f.reaction, f.currentReactionThreshold, f.nextReactionThreshold, f.currentStanding
      isHeader, isCollapsed, hasRep, id = f.isHeader, f.isCollapsed, f.isHeaderWithRep, f.factionID
      if name and id and (not isHeader or hasRep) then
        flag("atWar", id, f.atWarWith)
        flag("accountWide", id, f.isAccountWide)
        if f.isWatched then flags.watched = id end
        local active = frame.fetch("C_Reputation.IsFactionActive", i)
        if active == nil then flags.inactive = nil -- one unread faction would look active
        elseif active == false then flag("inactive", id, true) end
      end
    else
      local _
      name, _, standing, lo, hi, value, _, _, isHeader, isCollapsed, hasRep, _, _, id = GetFactionInfo(i)
    end
    if name then
      if isHeader then
        header, headerID = name, id
        if isCollapsed then collapsed[#collapsed + 1] = name end
      end
      if not isHeader or hasRep then
        out[#out + 1] = { id = id, name = name, group = header ~= name and header or nil,
          groupID = header ~= name and headerID or nil, standing = standing,
          label = standing and _G["FACTION_STANDING_LABEL" .. standing] or nil, value = value, min = lo, max = hi }
        if id then
          listed[id] = true
        end
      end
    end
  end
  -- The panel hides the factions of a collapsed group. Read the ones seen before by their ID, without opening the group.
  if collapsed[1] and modern and type(C_Reputation.GetFactionDataByID) == "function" then
    local closed, ids = {}, {}
    for _, name in ipairs(collapsed) do closed[name] = true end
    for id, group in pairs(chardb.factions or {}) do if not listed[id] and closed[group[1]] then ids[#ids + 1] = id end end
    table.sort(ids)
    for _, id in ipairs(ids) do
      local f, group = api(C_Reputation.GetFactionDataByID, id), chardb.factions[id]
      if type(f) == "table" and f.factionID == id and isPlainString(f.name) and frame.number(f.currentStanding) then
        out[#out + 1] = { id = id, name = f.name, group = group[1], groupID = group[2], standing = f.reaction,
          label = f.reaction and _G["FACTION_STANDING_LABEL" .. f.reaction] or nil,
          value = f.currentStanding, min = f.currentReactionThreshold, max = f.nextReactionThreshold }
        flag("atWar", id, f.atWarWith)
        flag("accountWide", id, f.isAccountWide)
        if f.isWatched then flags.watched = id end
      end
    end
  end
  return { factions = out, collapsed = collapsed, flags = flags }
end

-- Talents per tree for the active group (and the other group when dual spec exists).
-- GetTalentTabInfo's returns differ between client generations, so points are summed from ranks.
local function talentGroup(group)
  local tabs = {}
  for tab = 1, GetNumTalentTabs() do
    local a, b = GetTalentTabInfo(tab, false, false, group)
    local name = type(a) == "string" and a or b
    local list, spent = {}, 0
    for i = 1, GetNumTalents(tab, false, false) do
      local tname, _, tier, column, rank, maxRank = GetTalentInfo(tab, i, false, false, group)
      if tname then
        rank = rank or 0
        spent = spent + rank
        if rank > 0 then list[#list + 1] = { name = tname, tier = tier, col = column, rank = rank, max = maxRank } end
      end
    end
    table.sort(list, function(x, y) return x.tier < y.tier or (x.tier == y.tier and x.col < y.col) end)
    tabs[#tabs + 1] = { name = name, points = spent, talents = list }
  end
  return tabs
end

-- Newer clients (Forever included) keep class talents in one C_Traits tree: nodes are split into
-- the three class trees by the two widest horizontal gaps, the way the talent window lays them out.
function frame.traitTrees(cid)
  local T = C_Traits
  local ci = cid and T.GetConfigInfo(cid)
  if type(ci) ~= "table" or type(ci.treeIDs) ~= "table" or not ci.treeIDs[1] then return nil, "no active talent config" end
  local nodes = {}
  for _, nid in ipairs(T.GetTreeNodes(ci.treeIDs[1]) or {}) do
    local ni = T.GetNodeInfo(cid, nid)
    local eid = type(ni) == "table" and ((ni.activeEntry and ni.activeEntry.entryID) or (ni.entryIDs and ni.entryIDs[1]))
    local e = eid and T.GetEntryInfo(cid, eid)
    local d = type(e) == "table" and e.definitionID and T.GetDefinitionInfo(e.definitionID)
    if type(d) == "table" then
      local name = d.overrideName
      if not name and d.spellID and C_Spell and C_Spell.GetSpellInfo then
        local sp = C_Spell.GetSpellInfo(d.spellID)
        name = type(sp) == "table" and sp.name or nil
      end
      nodes[#nodes + 1] = { name = name, spell = d.spellID, rank = tonumber(ni.ranksPurchased) or 0, max = tonumber(ni.maxRanks) or 0,
        x = tonumber(ni.posX) or 0, y = tonumber(ni.posY) or 0, groups = ni.groupIDs }
    end
  end
  if #nodes == 0 then return nil, "no talent nodes" end
  local xs, seen = {}, {}
  for _, n in ipairs(nodes) do if not seen[n.x] then seen[n.x] = true; xs[#xs + 1] = n.x end end
  table.sort(xs)
  local gaps = {}
  for i = 2, #xs do gaps[#gaps + 1] = { at = xs[i], size = xs[i] - xs[i - 1] } end
  table.sort(gaps, function(a, b) return a.size > b.size end)
  local cuts = {}
  for i = 1, math.min(2, #gaps) do cuts[#cuts + 1] = gaps[i].at end
  table.sort(cuts)
  local trees = { { points = 0, talents = {} }, { points = 0, talents = {} }, { points = 0, talents = {} } }
  for _, n in ipairs(nodes) do
    local t = 1
    for _, c in ipairs(cuts) do if n.x >= c then t = t + 1 end end
    n.tree = t
  end
  for t = 1, 3 do
    local ys, cols, sy, sx = {}, {}, {}, {}
    for _, n in ipairs(nodes) do
      if n.tree == t then
        if not sy[n.y] then sy[n.y] = true; ys[#ys + 1] = n.y end
        if not sx[n.x] then sx[n.x] = true; cols[#cols + 1] = n.x end
      end
    end
    table.sort(ys); table.sort(cols)
    local rowOf, colOf = {}, {}
    for i, v in ipairs(ys) do rowOf[v] = i end
    for i, v in ipairs(cols) do colOf[v] = i end
    for _, n in ipairs(nodes) do
      if n.tree == t then
        trees[t].points = trees[t].points + n.rank
        if n.rank > 0 then
          trees[t].talents[#trees[t].talents + 1] = { name = n.name, spell = n.spell, tier = rowOf[n.y], col = colOf[n.x], rank = n.rank, max = n.max }
        end
      end
    end
    table.sort(trees[t].talents, function(a, b) return a.tier < b.tier or (a.tier == b.tier and a.col < b.col) end)
  end
  -- The talent window titles each tree with the name of the group its talents belong to.
  local titles = {}
  for _, row in ipairs(type(T.GetGroupDisplayInfoByTreeID) == "function" and api(T.GetGroupDisplayInfoByTreeID, ci.treeIDs[1]) or {}) do
    if type(row) == "table" and row.groupID and boundedText(row.displayName, 64) then titles[row.groupID] = row.displayName end
  end
  for _, n in ipairs(nodes) do
    local title
    for _, id in ipairs(type(n.groups) == "table" and n.groups or {}) do title = title or titles[id] end
    local tree = trees[n.tree]
    if tree.name == nil then tree.name = title or false elseif tree.name ~= title then tree.name = false end
  end
  for t = 1, 3 do trees[t].name = trees[t].name or nil end
  -- Forever has no UnitCharacterPoints. Its talent window shows the first currency of the tree, staged changes included.
  local rows = api(T.GetTreeCurrencyInfo, cid, ci.treeIDs[1], false)
  local currency = type(rows) == "table" and type(rows[1]) == "table" and rows[1] or {}
  return trees, itemNumber(currency.quantity, -1, 1000)
end

-- With dual spec every group has its own talent configuration. A group that cannot be read is named, never left out silently.
local function traitTalents()
  local S = C_SpecializationInfo or {}
  local out = { active = 1, source = "C_ClassTalents", groups = {} }
  local count, mark = itemNumber((api(GetNumSpecGroups)), 0, 5), frame.unread
  local active = count and itemNumber((api(S.GetActiveSpecGroup)), 0, count + 1)
  if active then out.active, out.specGroups, out.unspentGroups, out.unreadGroups = active, count, {}, {} end
  for group = active and 1 or out.active, active and count or out.active do
    local current = group == out.active
    local cid = current and C_ClassTalents.GetActiveConfigID()
      or not current and itemNumber((api(S.GetCombatConfigIDForSpecGroup, group)), 0, math.huge) or nil
    local ok, trees, unspent = pcall(frame.traitTrees, cid)
    if not ok and current then error(trees, 0) end
    if current and not trees then return nil, unspent end
    local spent = 0
    for _, tree in ipairs(ok and trees or {}) do spent = spent + tree.points end
    -- An unloaded configuration has neither spent nor unspent points.
    if current or ok and trees and spent + (unspent or 0) > 0 then
      out.groups[#out.groups + 1] = { group = group, trees = trees }
      if current then out.unspent = unspent end
      if active and unspent then out.unspentGroups[#out.unspentGroups + 1] = { group, unspent } end
    else out.unreadGroups[#out.unreadGroups + 1] = group end
  end
  if out.unspentGroups then out.unspentGroups = frame.listed(out.unspentGroups, mark) end
  return out
end

local function collectTalents()
  if not (GetNumTalentTabs and GetTalentInfo and GetNumTalents and GetNumTalentTabs() > 0) then
    if C_ClassTalents and C_ClassTalents.GetActiveConfigID and C_Traits and C_Traits.GetTreeNodes then return traitTalents() end
    return nil, "no talent API"
  end
  local active = GetActiveTalentGroup and GetActiveTalentGroup() or 1
  local groups = GetNumTalentGroups and GetNumTalentGroups() or 1
  local out = { active = active, unspent = UnitCharacterPoints and UnitCharacterPoints("player") or nil, groups = {} }
  for g = 1, groups do out.groups[#out.groups + 1] = { group = g, trees = talentGroup(g) } end
  return out
end

-- DungeonsForeverGear loads on demand. Its UI can be browsing another class
-- or build, so use our active talent capture and only its tree-to-spec map.
local refreshGearAdvice
do
  local slots = {"head", "neck", "shoulder", "back", "chest", "wrist", "hands", "waist",
    "legs", "feet", "finger", "trinket", "main", "off", "ranged"}
  local generation = 0

  local function selected(ns, talents)
    local _, class = UnitClass("player")
    local module = ns.BisModule
    if not isPlainString(class) or type(ns.BisRank) ~= "table" or type(module) ~= "table"
      or type(module.TreeSpecMap) ~= "table" then return end
    local key = class:lower()
    local specs, byClass = module.TreeSpecMap[key], ns.BisRank[key]
    if type(specs) ~= "table" or type(byClass) ~= "table" then return end
    local group
    for _, row in ipairs(talents.groups) do if row.group == talents.active then group = row end end
    if not group or not group.trees then return end
    local trees = group.trees
    local best, points = nil, 0
    for i = 1, 3 do
      local n = trees[i] and trees[i].points or 0
      if n > points then best, points = i, n end
    end
    if not best then return end
    local spec = specs[best]
    if spec == "cat" and module.cls == key and module.spec == "tank" then spec = "bear" end
    if not isPlainString(spec) or not spec:match("^[a-z]+$") or #spec > 12 then return end
    local ranks = byClass[spec]
    if type(ranks) == "table" then return ranks, {class = class, spec = spec, slots = {}} end
  end

  local function ranked(rows, sources)
    if type(rows) ~= "table" then return end
    local best, ids = {}, {}
    for i = 1, math.min(#rows, 100) do
      local row = rows[i]
      if type(row) == "table" then
        local id, rank = row[1], row[2]
        if type(id) == "number" and id > 0 and id <= 2147483647 and id % 1 == 0
          and type(rank) == "number" and rank > 0 and rank <= 100 and rank % 1 == 0 then
          if not best[id] then ids[#ids + 1] = id end
          best[id] = math.min(best[id] or rank, rank)
        end
      end
    end
    if #ids == 0 then return end
    table.sort(ids, function(a, b) return best[a] < best[b] or (best[a] == best[b] and a < b) end)
    local out = {}
    for i = 1, math.min(5, #ids) do
      local id = ids[i]
      local row = {id, best[id]}
      -- GearSrc may lazily decode a single metadata entry. Never call GearCatalog.Ensure.
      local ok, label = pcall(function() return sources and sources[id] end)
      if ok and isPlainString(label) and #label > 0 and #label <= 512 and not label:find("%c") then
        row[3] = chunks(label, 64)[1]
      end
      out[i] = row
    end
    return out
  end

  local function clear()
    if not chardb.gearAdviceSent then return end
    supplement("gearAdvice.unavailable", {}, time(), activeSinks())
    chardb.gearAdviceSent, lastHash.gearAdvice = nil, nil
  end

  refreshGearAdvice = function(talents)
    generation = generation + 1
    local ticket, ns = generation, rawget(_G, "DF_NS")
    if type(ns) ~= "table" or not talents then clear(); return end
    -- DFG is load-on-demand: before the player opens its tab this session, BisRank is absent.
    -- Keep the advice Cloud already has instead of clearing it on every login.
    if type(ns.BisRank) ~= "table" then return end
    local ok, ranks, data = pcall(selected, ns, talents)
    if not ok or not ranks then clear(); return end
    local index = 0
    local function step()
      if ticket ~= generation then return end
      if api(InCombatLockdown) then pending.talents = true; return end
      index = index + 1
      local slot = slots[index]
      local success, rows = pcall(function() return ranked(ranks[slot], ns.GearSrc) end)
      if success then data.slots[slot] = rows end
      if index < #slots then C_Timer.After(0, step); return end
      if not next(data.slots) then clear(); return end
      local body = json(data)
      if body == lastHash.gearAdvice then return end
      supplement("gearAdvice", data, time(), activeSinks())
      lastHash.gearAdvice, chardb.gearAdviceSent = body, true
    end
    C_Timer.After(0, step)
  end
end

-- Forever's legacy tree (C_Traits config type 3), the same reads DungeonsForeverClass makes:
-- each node's rank, position, points needed in the tree, and its spell name and description.
-- TraitTree and TraitCurrency in the Forever 1.60.1 client (https://wuxianwow.com/legacy).
local LEGACY_TREES = { {1187, "专业"}, {1188, "冒险"}, {1189, "充裕"} }
local LEGACY_CURRENCY = 4225
local function collectLegacy()
  local T = C_Traits
  if type(T) ~= "table" then return nil, "no legacy tree API" end
  local configs = api(T.GetConfigsByType, 3)
  local cid = type(configs) == "table" and configs[1]
  if type(cid) ~= "number" then return nil, "no legacy tree config" end
  local ci = api(T.GetConfigInfo, cid)
  if type(ci) ~= "table" or type(ci.treeIDs) ~= "table" then return nil, "no legacy trees" end
  local configured = {}
  for _, tid in ipairs(ci.treeIDs) do if type(tid) == "number" then configured[tid] = true end end
  local out, rankSpent, currency = { trees = {} }, 0, nil
  for _, knownTree in ipairs(LEGACY_TREES) do
    local tid, name = knownTree[1], knownTree[2]
    local nodes = configured[tid] and api(T.GetTreeNodes, tid)
    if type(nodes) == "table" and #nodes > 0 then
      local tree = { id = tid, name = name, spent = 0, nodes = {} }
      for _, nid in ipairs(nodes) do
        local ni = api(T.GetNodeInfo, cid, nid)
        local rank = type(ni) == "table" and ni.ID ~= 0 and tonumber(ni.ranksPurchased)
        if rank then
          local nd = { id = nid, rank = rank, max = tonumber(ni.maxRanks),
            x = (tonumber(ni.posX) or 0), y = (tonumber(ni.posY) or 0) }
          for _, c in ipairs(type(ni.conditionIDs) == "table" and ni.conditionIDs or {}) do
            local cd = api(T.GetConditionInfo, cid, c)
            local need = type(cd) == "table" and tonumber(cd.spentAmountRequired) or 0
            if need > (nd.needSpent or 0) then nd.needSpent = need end
          end
          local entry = type(ni.activeEntry) == "table" and ni.activeEntry.entryID
          if not entry and type(ni.entryIDs) == "table" and #ni.entryIDs == 1 then entry = ni.entryIDs[1] end
          local e = type(entry) == "number" and api(T.GetEntryInfo, cid, entry)
          local d = type(e) == "table" and type(e.definitionID) == "number" and api(T.GetDefinitionInfo, e.definitionID)
          if type(d) == "table" and type(d.spellID) == "number" then
            nd.spell = d.spellID
            local spells = type(C_Spell) == "table" and C_Spell or {}
            local sp = api(spells.GetSpellInfo, d.spellID)
            if type(sp) == "table" and isPlainString(sp.name) then nd.name = sp.name end
            local desc = api(spells.GetSpellDescription, d.spellID)
            if isPlainString(desc) and desc ~= "" then nd.desc = desc:sub(1, 400) end
          end
          tree.spent = tree.spent + nd.rank
          tree.nodes[#tree.nodes + 1] = nd
        end
      end
      if #tree.nodes ~= #nodes then
        tree.spent = nil -- a partial node read cannot establish the tree's spend
        rankSpent = nil
      elseif rankSpent then
        rankSpent = rankSpent + tree.spent
      end
      -- Currency 4225 is shared across the trees. Read it once, never sum copies.
      if not currency then
        -- Include staged changes, as GetNodeInfo does for the displayed ranks.
        local rows = api(T.GetTreeCurrencyInfo, cid, tid, false)
        for _, row in ipairs(type(rows) == "table" and rows or {}) do
          if type(row) == "table" and row.traitCurrencyID == LEGACY_CURRENCY then currency = row; break end
        end
      end
      table.sort(tree.nodes, function(a, b) return a.y < b.y or (a.y == b.y and a.x < b.x) end)
      -- A tree without one readable node is unread, not empty.
      if tree.nodes[1] then out.trees[#out.trees + 1] = tree end
    end
  end
  if #out.trees == 0 then return nil, "no readable legacy nodes" end
  if currency then
    out.available, out.total, out.spent = tonumber(currency.quantity), tonumber(currency.maxQuantity), tonumber(currency.spent)
    out.max = itemNumber(currency.maxQuantity, 0, 2^53) -- the cap the game's own Legacy tooltip shows
  end
  if #out.trees == #LEGACY_TREES then out.spent = out.spent or rankSpent end
  if out.spent and out.available then out.earned = out.spent + out.available end
  frame.legacyEarned = out.earned
  return out
end

-- The Blizzard provider uses the same explored-only API. The static client index
-- supplies the full set and groups every tile of a single overlay under one ID.
local function collectExploration()
  local maps = type(addon) == "table" and addon.explorationMaps
  local getTextures = type(C_MapExplorationInfo) == "table" and C_MapExplorationInfo.GetExploredMapTextures
  local getArt = type(C_Map) == "table" and C_Map.GetMapArtID
  if type(maps) ~= "table" or type(getTextures) ~= "function" or type(getArt) ~= "function" then
    return nil, "no map exploration API"
  end
  local out = { zones = {} }
  for mapID, map in pairs(maps) do
    if api(getArt, mapID) == map.artID then
      -- On a supported map a successful nil result means no revealed textures.
      local ok, overlays = pcall(getTextures, mapID)
      if ok and (overlays == nil or type(overlays) == "table") then
        local known, seen = true, {}
        for _, overlay in ipairs(overlays or {}) do
          local files = type(overlay) == "table" and overlay.fileDataIDs
          local matched = false
          for _, file in ipairs(type(files) == "table" and files or {}) do
            local id = type(file) == "number" and map.textures[file]
            if id then seen[id], matched = true, true end
          end
          if not matched then known = false; break end -- never report a mismatched map as unexplored
        end
        if known then
          local explored = {}
          for id in pairs(seen) do explored[#explored + 1] = id end
          table.sort(explored)
          out.zones[#out.zones + 1] = { mapID = mapID, artID = map.artID, explored = explored }
        end
      end
    end
  end
  if #out.zones == 0 then return nil, "no supported map art returned exploration" end
  table.sort(out.zones, function(a, b) return a.mapID < b.mapID end)
  return out
end

-- Quests an NPC actually offered when the player opened its dialog. Lets the assistant learn
-- what quest data gets wrong (a missing prerequisite, a higher level gate). Reads only the
-- dialog the player opened; nothing is clicked or requested.
local MAX_OFFER_NPCS = 300
local function dialogNpc()
  local guid = UnitGUID and UnitGUID("npc")
  if type(guid) ~= "string" then return nil end
  local kind, id = guid:match("^(%a+)%-%d+%-%d+%-%d+%-%d+%-(%d+)%-")
  if kind ~= "Creature" then return nil end
  return tonumber(id)
end

-- full = the list is everything the NPC offers right now (gossip or greeting window);
-- a single quest detail window only proves that one quest is offered.
local function offeredQuests(event)
  local ids = {}
  if event == "GOSSIP_SHOW" then
    if not (C_GossipInfo and C_GossipInfo.GetAvailableQuests) then return nil end
    for _, q in ipairs(C_GossipInfo.GetAvailableQuests() or {}) do
      if not q.questID then return nil end
      ids[#ids + 1] = q.questID
    end
    return ids, true
  elseif event == "QUEST_GREETING" then
    if not (GetNumAvailableQuests and GetAvailableQuestInfo) then return nil end
    for i = 1, GetNumAvailableQuests() do
      local id = select(5, GetAvailableQuestInfo(i))
      if not id then return nil end
      ids[#ids + 1] = id
    end
    return ids, true
  elseif event == "QUEST_DETAIL" then
    local id = GetQuestID and GetQuestID()
    if not id or id == 0 then return nil end
    return { id }, false
  end
end

-- The game's next weekly reset (epoch seconds), or nil when the client has no such API.
local WEEK = 7 * 86400
local function nextWeeklyReset()
  local api = C_DateAndTime and C_DateAndTime.GetSecondsUntilWeeklyReset
  if type(api) ~= "function" then return nil end
  local ok, seconds = pcall(api)
  if not ok or type(seconds) ~= "number" or seconds <= 0 or seconds > WEEK then return nil end
  return time() + math.floor(seconds)
end

local function recordOffers(event)
  local npc = dialogNpc()
  if not npc then return end
  local ids, full = offeredQuests(event)
  if not ids then return end
  chardb.offers = chardb.offers or {}
  local level = UnitLevel("player")
  local prev = chardb.offers[npc]
  local q = {}
  local since = time()
  local reset = nextWeeklyReset()
  -- A detail window adds to the same week's list only: weekly givers rotate what they offer at reset.
  if not full and prev and prev.lvl == level and (not reset or (prev.since or prev.t or 0) >= reset - WEEK) then
    for _, id in ipairs(prev.q or {}) do q[#q + 1] = id end
    full = prev.full
    since = prev.since or prev.t or since
  end
  for _, id in ipairs(ids) do
    local seen = false
    for _, x in ipairs(q) do if x == id then seen = true break end end
    if not seen then q[#q + 1] = id end
  end
  table.sort(q)
  chardb.offers[npc] = { t = time(), since = since, lvl = level, q = q, full = full or false }
  local list = {}
  for id, e in pairs(chardb.offers) do list[#list + 1] = { npc = id, t = e.t, since = e.since or e.t, lvl = e.lvl, q = e.q, full = e.full } end
  table.sort(list, function(a, b) return a.t > b.t end)
  for i = #list, MAX_OFFER_NPCS + 1, -1 do chardb.offers[list[i].npc] = nil; list[i] = nil end
  emit("offers", { npcs = list, nextWeeklyReset = reset })
end

local EQUIP_TOOLTIP = "ForeverLinkEquipmentTooltip"
local equipTooltip

local function enchantTooltipText(slot, link)
  local itemString = link:match("|H([^|]+)|h") or link
  local plain, replaced = itemString:gsub("^(item:%d+:)%d+", "%10", 1)
  if replaced == 0 then return end
  equipTooltip = equipTooltip or api(CreateFrame, "GameTooltip", EQUIP_TOOLTIP, UIParent, "GameTooltipTemplate")
  local tip = equipTooltip
  if not tip then return end

  api(tip.SetOwner, tip, UIParent, "ANCHOR_NONE")
  api(tip.ClearLines, tip)
  api(tip.SetHyperlink, tip, plain)
  local baseline = {}
  for i = 1, api(tip.NumLines, tip) or 0 do
    local line = _G[EQUIP_TOOLTIP .. "TextLeft" .. i]
    local text = line and api(line.GetText, line)
    if type(text) == "string" then baseline[text] = (baseline[text] or 0) + 1 end
  end

  local result
  if next(baseline) then
    api(tip.ClearLines, tip)
    api(tip.SetInventoryItem, tip, "player", slot)
    for i = 1, api(tip.NumLines, tip) or 0 do
      local line = _G[EQUIP_TOOLTIP .. "TextLeft" .. i]
      local text = line and api(line.GetText, line)
      if type(text) == "string" and (baseline[text] or 0) > 0 then
        baseline[text] = baseline[text] - 1
      elseif type(text) == "string" and #text > 0 and #text <= 200 then
        -- Ignore inventory-only differences such as binding and durability. Require
        -- a single extra green line, the standard color for a permanent enchant.
        local r, g, b = api(line.GetTextColor, line)
        if r and g and b and g > r and g > b then
          if result then result = nil; break end
          result = text
        end
      end
    end
  end
  api(tip.Hide, tip)
  return result
end

local equipLevelsMissing, equipRetrying

-- Equipped items by inventory slot (1 head .. 19 tabard); empty slots are left out.
-- What is worn and how worn out it is, without a tooltip. Nil when a link is hidden.
function frame.wornNow()
  local out = {}
  for slot = 1, 19 do
    local link = api(GetInventoryItemLink, "player", slot)
    if type(link) ~= "nil" and not isPlainString(link) then return end
    local cur, max = api(GetInventoryItemDurability, slot)
    out[slot] = (link or "") .. " " .. (itemNumber(cur, -1, 2^31) or "") .. "/" .. (itemNumber(max, -1, 2^31) or "")
  end
  return table.concat(out, "|")
end

local function collectEquip(durabilityOnly)
  if not (GetInventoryItemID or GetInventoryItemLink) then return nil, "no inventory API" end
  if not durabilityOnly then frame.worn = frame.wornNow() end
  local out, missing = {}, false
  for slot = 1, 19 do
    local link = api(GetInventoryItemLink, "player", slot)
    if not isPlainString(link) then link = nil end
    local id = itemNumber((api(GetInventoryItemID, "player", slot)), 0, math.huge) or itemIDFromLink(link)
    if id then
      local cur, max = api(GetInventoryItemDurability, slot)
      local detail, equipLoc, classID, subclassID
      if durabilityOnly then detail = {} else detail, equipLoc, classID, subclassID = itemDetail(link, id) end
      detail.cur, detail.max = cur, max
      if not durabilityOnly then
        local field = type(link) == "string" and link:match("item:%d+:(%d*)[:|]")
        local enchant = field and tonumber(field)
        detail.enchantUnknown = not field or nil
        if enchant and enchant > 0 then
          detail.enchant = enchant
          local key = slot .. link -- a lost point of durability changes no enchant
          frame.enchants = frame.enchants or {}
          detail.enchantText = frame.enchants[key] or enchantTooltipText(slot, link)
          frame.enchants[key] = detail.enchantText
        end
        if slot == 16 or slot == 17 then detail.equipLoc = equipLoc end
        if slot == 18 and classID == 2 then detail.subclass = subclassID end
        if not detail.itemLevel or not detail.quality then missing = true end
      end
      out[#out + 1] = { slot, id, next(detail) and detail or nil }
    end
  end
  if not durabilityOnly then equipLevelsMissing = missing end
  return { items = out }
end

local function collectRepair()
  local copper, canRepair = api(GetRepairAllCost)
  if type(copper) ~= "number" or (canRepair == false and copper > 0) then return nil, "no repair quote at this merchant" end
  local equipment = collectEquip(true)
  local missing
  for _, item in ipairs(equipment and equipment.items or {}) do
    local d = item[3]
    if d and type(d.cur) == "number" and type(d.max) == "number" then
      missing = (missing or 0) + math.max(0, d.max - d.cur)
    end
  end
  return { copper = copper, missing = missing }
end

local function attackPower(fn)
  local base, pos, neg = api(fn, "player")
  if type(base) == "number" then return { base = base, pos = pos, neg = neg } end
end

-- Direct physical equip effects for the legacy estimate and for inspecting the gear.
-- The native ranged character-sheet total uses its own modifier and does not add this subtotal.
local function readHitPercent()
  equipTooltip = equipTooltip or api(CreateFrame, "GameTooltip", EQUIP_TOOLTIP, UIParent, "GameTooltipTemplate")
  local tip = equipTooltip
  if not (tip and GetInventoryItemID) then return end
  local total, found, unread = 0, false, false
  for slot = 1, 19 do
    if api(GetInventoryItemID, "player", slot) then
      api(tip.SetOwner, tip, UIParent, "ANCHOR_NONE")
      api(tip.ClearLines, tip)
      api(tip.SetInventoryItem, tip, "player", slot)
      local lines = api(tip.NumLines, tip) or 0
      if lines < 2 then unread = true end -- the client is still loading this item
      for i = 1, lines do
        local line = _G[EQUIP_TOOLTIP .. "TextLeft" .. i]
        local text = line and api(line.GetText, line)
        if type(text) == "string" and #text <= 200 and not text:find("法术", 1, true) and not text:lower():find("spell", 1, true) then
          local zh = text:match("^装备：%s*(.+)") or text:match("^装备:%s*(.+)")
          local n = zh and (zh:match("^命中几率提高%s*(%d+%.?%d*)%s*%%") or zh:match("击中目标的几率提高%s*(%d+%.?%d*)%s*%%"))
            or text:match("^Equip:.*[Cc]hance to hit[^%d]-by%s*(%d+%.?%d*)%s*%%")
          if n then total = total + tonumber(n); found = true end
        end
      end
    end
  end
  -- Without a line that this reader knows, the gear can still have hit in another wording. Send nothing, not 0.
  return found and total or nil, unread
end

-- Every buff that comes or goes reads the stats again. The tooltips only change with the gear.
local function equippedHitPercent()
  local links = {}
  for slot = 1, 19 do
    local link = api(GetInventoryItemLink, "player", slot)
    links[slot] = type(link) == "string" and not api(issecretvalue, link) and link or ""
  end
  local gear = table.concat(links, "|")
  local known = frame.hitGear
  if known and known.gear == gear then return known.percent end
  local percent, unread = readHitPercent()
  frame.hitGear = not unread and gear:find("item:", 1, true) and { gear = gear, percent = percent } or nil
  return percent
end

-- The character sheet's own numbers. Hit is the rating bonus plus the modifier, as the sheet adds them.
function frame.statsSheet(data)
  local num = frame.number
  local function read(fn, ...) return num((api(fn, ...)), 2) end
  local function sum(a, b) return a and b and num(a + b, 2) or nil end
  data.dodge, data.parry, data.block = read(GetDodgeChance), read(GetParryChance), read(GetBlockChance)
  data.blockValue, data.spellCrit = read(GetShieldBlock), read(GetSpellCritChance)
  data.spellHealing, data.armorPenetration, data.spellPenetration = read(GetSpellBonusHealing), read(GetArmorPenetration), read(GetSpellPenetration)
  local base, modifier = api(UnitDefenseSkill, "player")
  if num(base) then data.defense = { base = num(base), modifier = num(modifier) } end
  data.spellPower, data.attributeBuffs = {}, {}
  for i, name in ipairs({ "holy", "fire", "nature", "frost", "shadow", "arcane" }) do data.spellPower[name] = read(GetSpellBonusDamage, i + 1) end
  for i, name in ipairs({ "strength", "agility", "stamina", "intellect", "spirit" }) do
    local _, _, up, down = api(UnitStat, "player", i)
    data.attributeBuffs[name] = sum(num(up), num(down))
  end
  local melee, ranged, spell = read(GetCombatRatingBonus, CR_HIT_MELEE), read(GetCombatRatingBonus, CR_HIT_RANGED), read(GetCombatRatingBonus, CR_HIT_SPELL)
  data.hit = { melee = sum(melee, read(GetHitModifier)), offhand = sum(melee, read(GetOffhandHitModifier)),
    ranged = sum(ranged, read(GetRangedHitModifier)), spell = sum(spell, read(GetSpellHitModifier)) }
  local rangedHaste, ammoHaste = api(GetRangedHaste)
  data.haste = { melee = read(GetMeleeHaste), ranged = sum(num(rangedHaste), num(ammoHaste)), spell = read(UnitSpellHaste, "player") }
  local main, off, far = api(GetExpertise)
  data.expertise = { main = num(main, 2), off = num(off, 2), ranged = num(far, 2) }
  local low, high, offLow, offHigh = api(UnitDamage, "player")
  if num(low) and num(high) then data.mainDamage = { min = math.floor(low), max = math.ceil(high) } end
  -- The client reports numbers for an empty off hand too. Only a second swing speed means there is a weapon.
  if num((select(2, api(UnitAttackSpeed, "player")))) and num(offLow) and num(offHigh) then
    data.offDamage = { min = math.floor(offLow), max = math.ceil(offHigh) }
  end
  local overall, equipped = api(GetAverageItemLevel)
  data.itemLevel = { equipped = num(equipped, 2), overall = num(overall, 2) }
  for key, value in pairs(data) do if type(value) == "table" and not next(value) then data[key] = nil end end
end

-- The game can hide the player's numbers outside combat too, such as in a PvP match. One hidden field is left out.
-- With two or more of these four groups hidden, the read failed, and the last good record stays.
function frame.statsHidden(data)
  local function unread(fn, ...)
    if not fn then return false end
    for i = 1, select("#", ...) do
      local value = select(i, ...)
      if value == nil or issecretvalue and api(issecretvalue, value) then return true end
    end
    return false
  end
  local a, melee, ranged, count = data.attributes or {}, data.meleeAP or {}, data.rangedAP or {}, 0
  for _, hidden in ipairs({ unread(UnitStat, a.strength, a.agility, a.stamina, a.intellect, a.spirit), unread(UnitArmor, data.armor),
    unread(UnitAttackPower, melee.base) or unread(UnitRangedAttackPower, ranged.base),
    unread(GetCritChance, data.meleeCrit) or unread(GetRangedCritChance, data.rangedCrit) }) do
    if hidden then count = count + 1 end
  end
  return count > 1
end

local function collectStats()
  local speed, min, max = api(UnitRangedDamage, "player")
  local main, off = api(UnitAttackSpeed, "player")
  local _, armor = api(UnitArmor, "player")
  local attributes, resistances, ratingBonus = {}, {}, {}
  for i, name in ipairs({ "strength", "agility", "stamina", "intellect", "spirit" }) do
    local _, effective = api(UnitStat, "player", i)
    attributes[name] = effective
  end
  for i, name in ipairs({ "holy", "fire", "nature", "frost", "shadow", "arcane" }) do
    -- base, real, effective, bonus. The character sheet shows the third.
    local _, real, effective = frame.fetch("UnitResistance", "player", i)
    resistances[name] = effective or real
  end
  for key, id in pairs({ meleeHit = CR_HIT_MELEE, rangedHit = CR_HIT_RANGED, spellHit = CR_HIT_SPELL,
    meleeCrit = CR_CRIT_MELEE, rangedCrit = CR_CRIT_RANGED, spellCrit = CR_CRIT_SPELL,
    meleeHaste = CR_HASTE_MELEE, rangedHaste = CR_HASTE_RANGED, spellHaste = CR_HASTE_SPELL,
    defense = CR_DEFENSE_SKILL, expertise = CR_EXPERTISE, dodge = CR_DODGE, parry = CR_PARRY, block = CR_BLOCK }) do
    ratingBonus[key] = api(GetCombatRatingBonus, id)
  end
  local data = {
    rangedAP = attackPower(UnitRangedAttackPower), meleeAP = attackPower(UnitAttackPower),
    rangedCrit = api(GetRangedCritChance), meleeCrit = api(GetCritChance), hitModifier = api(GetHitModifier),
    rangedHitModifier = api(GetRangedHitModifier),
    rangedDamage = speed and { min = min, max = max, speed = speed } or nil,
    attackSpeed = main and { main = main, off = off } or nil,
    attributes = next(attributes) and attributes or nil, resistances = next(resistances) and resistances or nil,
    armor = armor, healthMax = api(UnitHealthMax, "player"),
    manaMax = api(UnitPowerMax, "player", 0) or api(UnitManaMax, "player"),
    ratingBonus = next(ratingBonus) and ratingBonus or nil,
  }
  if frame.statsHidden(data) then return nil, "hidden" end
  frame.statsSheet(data)
  frame.readable(data)
  if next(data) then data.itemHitPercent = equippedHitPercent() end
  if next(data) then return data end
  return nil, "no supported stat reads"
end

local function collectAuras()
  local modern = C_UnitAuras and C_UnitAuras.GetAuraDataByIndex
  if not (modern or UnitBuff) then return nil, "no player buff API" end
  local buffs, clock, partial = {}, frame.number((api(GetTime)))
  local function secret(v) return issecretvalue and issecretvalue(v) end
  local function read(i)
    if modern then
      local ok, aura = pcall(modern, "player", i, "HELPFUL")
      if ok then
        if secret(aura) then return false end
        if aura == nil then return nil end
        local name = aura.name
        if secret(name) or name == nil then return false end
        return name, aura.spellId, aura.expirationTime
      end
      if not UnitBuff then return false end
    end
    local name, _, c, _, _, f, g, _, _, j, k = UnitBuff("player", i)
    if secret(name) or (modern and name == nil) then return false end
    if type(c) == "string" or type(g) == "number" then return name, k, g end -- legacy rank and icon
    return name, j, f
  end
  for i = 1, 64 do
    -- Only a readable nil ends the list. A refused slot must not hide later slots.
    local ok, name, spellID, expires = pcall(read, i)
    if not ok then
      partial = true
    elseif name == nil then
      break
    elseif type(name) ~= "string" or name:find("\\", 1, true) then
      partial = true
    else
      if secret(spellID) or secret(expires) then partial = true end
      spellID, expires = frame.number(spellID), frame.number(expires)
      local remaining = expires and expires > 0 and clock and math.max(0, math.ceil(expires - clock)) or nil
      buffs[#buffs + 1] = { name = name, spellID = spellID, remainingSeconds = remaining }
    end
  end
  if partial and #buffs == 0 then return nil, "hidden" end
  return { buffs = buffs, partial = partial }
end

local function cooldownRemaining(start, duration, enabled, clock, craft)
  if api(issecretvalue, start) or api(issecretvalue, duration) or api(issecretvalue, enabled) then return end
  if type(start) ~= "number" or type(duration) ~= "number" or type(clock) ~= "number"
    or enabled == 0 or enabled == false then return end
  -- The shared global cooldown is not this item's own timer.
  if not craft and duration <= 2 then return 0 end
  -- It does not establish a profession timer either.
  if craft then
    if duration > 0 and duration <= 2 then return nil, "gcd" end
    if not (duration >= 0 and duration <= crafting.maxDuration
      and math.abs(start) < math.huge and math.abs(clock) < math.huge) then return end
    -- After a clock reset an active cooldown can start in the previous
    -- 32-bit millisecond interval. A start still in the future is invalid.
    local wrap = 4294967.296
    if start > clock then
      start = start - wrap
      -- A valid start must lie within this cooldown's own duration. A
      -- 30-day timer can span more than half a client clock interval.
      if start > clock or clock - start > duration then return end
    end
  end
  -- Round up so a positive fraction of a second still counts as a cooldown.
  return duration == 0 and 0 or math.max(0, math.ceil(start + duration - clock))
end

local function itemCooldown(id, clock, slot, craft)
  local start, duration, enabled = api(C_Container and C_Container.GetItemCooldown, id)
  if not craft and (type(start) ~= "number" or type(duration) ~= "number") then
    start, duration, enabled = api(GetItemCooldown, id)
  end
  local remaining = cooldownRemaining(start, duration, enabled, clock, craft)
  if slot then
    local equippedStart, equippedDuration, equippedEnabled = api(GetInventoryItemCooldown, "player", slot)
    local equipped = cooldownRemaining(equippedStart, equippedDuration, equippedEnabled, clock)
    if equipped ~= nil then remaining = math.max(remaining or 0, equipped) end
  end
  return remaining
end

local function collectMeta()
  local data = { bindLocation = api(GetBindLocation) }
  local skills = collectSkills()
  for _, list in ipairs({ skills and skills.skills or {}, skills and skills.other or {} }) do for _, skill in ipairs(list) do
    if (skill.skillLine == 762 or RIDING[skill.name]) and type(skill.rank) == "number" then
      data.ridingRank = math.max(data.ridingRank or 0, skill.rank)
    end
  end end
  local currency = C_CurrencyInfo or {}
  local count, mark = api(currency.GetCurrencyListSize or GetCurrencyListSize), frame.unread
  if type(count) == "number" then
    local rows = {}
    local details, collapsed = {}, {}
    for i = 1, math.min(count, 100) do
      if currency.GetCurrencyListInfo then
        local row = api(currency.GetCurrencyListInfo, i)
        if type(row) == "table" and row.name and not row.isHeader then
          rows[#rows + 1] = { id = row.currencyID, name = row.name, quantity = row.quantity }
          -- The client writes 0 for "no cap".
          local cap, week = itemNumber(row.maxQuantity, 0, math.huge), row.canEarnPerWeek and itemNumber(row.maxWeeklyQuantity, 0, math.huge) or nil
          if frame.number(row.currencyID) and (cap or week or row.isAccountWide) then
            details[#details + 1] = { id = row.currencyID, max = cap, weekMax = week,
              weekEarned = week and frame.number(row.quantityEarnedThisWeek) or nil, accountWide = row.isAccountWide and true or nil }
          end
        elseif type(row) == "table" and isPlainString(row.name) and row.isHeader and row.isHeaderExpanded == false then
          collapsed[#collapsed + 1] = row.name
        end
      else
        local name, header, _, _, _, quantity = api(GetCurrencyListInfo, i)
        if type(name) == "string" and not header and type(quantity) == "number" then
          rows[#rows + 1] = { name = name, quantity = quantity }
        end
      end
    end
    data.currencies = frame.listed(rows, mark)
    if currency.GetCurrencyListInfo and data.currencies then data.currencyDetails, data.currencyCollapsed = details, collapsed end
  end
  local remaining = itemCooldown(6948, api(GetTime))
  -- The cooldown reads as ready when the player has no hearthstone.
  if remaining ~= nil and frame.fetch("C_Item.GetItemCount|GetItemCount", 6948) ~= 0 then data.hearthCooldown = { remainingSeconds = remaining, ready = remaining == 0 } end
  if next(data) then return data end
  return nil, "no supported character metadata read"
end

-- Which auction house the player opened. Gadgetzan, Booty Bay and Everlook are the only auction
-- houses in their zones, so the zone tells a neutral house from the player's faction house.
local NEUTRAL_AH_MAPS = { [1446] = true, [1434] = true, [1452] = true, [71] = true, [210] = true, [224] = true, [83] = true }
local NEUTRAL_AH_ZONES = { ["Tanaris"] = true, ["Stranglethorn Vale"] = true, ["Cape of Stranglethorn"] = true, ["Winterspring"] = true,
  ["塔纳利斯"] = true, ["荆棘谷"] = true, ["荆棘谷海角"] = true, ["冬泉谷"] = true }
local MAX_AH_VISITS = 40
-- Only an auction house opened in this session labels prices; Auctionator's saved values may be from either house.
local sessionMarket
local openAuction, waitingForOwned, mailboxOpen
local RESULT_LIMIT = 500
local LOT_LOOKBACK = 3 * 86400 -- up to 48h listed, plus time for delivery and the inbox read
local SALE_DELAY = 3600
local AUCTION_MAIL_LIFETIME = 30 * 86400

local function trimAuctionRows(rows, field, at)
  while rows[1] and (#rows > RESULT_LIMIT or rows[1][field] < at - AUCTION_MAIL_LIFETIME) do
    table.remove(rows, 1)
  end
end

local function pendingAuctions()
  if not chardb.pendingAuctions then chardb.pendingAuctions = {notices = {}, owned = {}} end
  return chardb.pendingAuctions
end

local function emitAuctionPending(at)
  local state = pendingAuctions()
  trimAuctionRows(state.notices, "at", at)
  trimAuctionRows(state.owned, "seenAt", at)
  local owned, items, names = {}, {}, {}
  for _, row in ipairs(state.notices) do
    if row.item then items[row.item] = true end
    names[row.name] = true
  end
  for _, row in ipairs(state.owned) do
    owned[#owned + 1] = {item = row.item, name = row.name, quantity = row.quantity, gross = row.gross,
      house = row.house, seenAt = row.seenAt}
    items[row.item] = true
  end
  local lots = {}
  for _, row in ipairs(chardb.auctionLots or {}) do
    if items[row.item] or names[row.name] then
      lots[#lots + 1] = {item = row.item, name = row.name, quantity = row.quantity, buyout = row.total and row.buyout or nil,
        house = row.house, at = row.firstSeen or row.at, lastSeenAt = row.at}
    end
  end
  emit("auctionPending", {notices = state.notices, owned = owned, lots = lots})
end

local function observeSoldRows(sold, house, at, partial)
  local changed = not chardb.pendingAuctions
  local state, used = pendingAuctions(), {}
  for _, row in ipairs(sold) do
    local found
    for _, previous in ipairs(state.owned) do
      if previous.house == house and (row.auctionID or not used[previous]) then
        if row.auctionID then
          found = row.auctionID == previous.auctionID
        else
          found = not previous.auctionID and not previous.left and at - previous.seenAt <= SALE_DELAY
            and row.item == previous.item and row.quantity == previous.quantity and row.gross == previous.gross
        end
        if found then
          used[previous] = true
          if not previous.name and row.name then previous.name, changed = row.name, true end
          if not previous.gross and row.gross then previous.gross, changed = row.gross, true end
          break
        end
      end
    end
    if not found then
      row.house, row.seenAt = house, at
      state.owned[#state.owned + 1] = row
      used[row], changed = true, true
    end
  end
  if not partial then
    for _, row in ipairs(state.owned) do
      if row.house == house and not row.auctionID and not used[row] then row.left = true end
    end
  end
  if changed then emitAuctionPending(at) end
end

local function auctionItemName(id)
  return api(C_Item and (C_Item.GetItemNameByID or C_Item.GetItemInfo) or GetItemInfo, id)
end

local function modernOwned()
  return not (Auctionator and Auctionator.Constants and Auctionator.Constants.IsLegacyAH and GetNumAuctionItems)
    and C_AuctionHouse and C_AuctionHouse.GetNumOwnedAuctions and C_AuctionHouse.GetOwnedAuctionInfo
end

-- A compatible provider can return regional references. Only an explicit house match qualifies.
function frame.auctionatorLoaded()
  local loaded = api(C_AddOns and C_AddOns.IsAddOnLoaded or IsAddOnLoaded, "Auctionator")
  return not (issecretvalue and issecretvalue(loaded)) and loaded == true
end

function frame.housePrice(prices, genuine, item, house)
  if not prices then return end
  if not genuine then
    if not house or house ~= sessionMarket or not prices.IsAuctionDataExactByItemID then return end
    local exact = api(prices.IsAuctionDataExactByItemID, ADDON_NAME, item)
    if (issecretvalue and issecretvalue(exact)) or exact ~= true then return end
  end
  return frame.number((api(prices.GetAuctionPriceByItemID, ADDON_NAME, item)))
end

-- An active auction's buyoutAmount is one item's price on the current client, while a sold row carries
-- the total. No field says which, so compare it with a price known for one item: the player's last post,
-- then the lowest listing. Returns the total and the unit price, or the raw number and nil if it stays unclear.
-- These live on the frame because this file is close to Lua's limit of 200 locals.
function frame.auctionPrice(item, quantity, raw, house)
  if quantity == 1 or raw == 0 then return raw, raw end
  local posts = type(AUCTIONATOR_POSTING_HISTORY) == "table" and AUCTIONATOR_POSTING_HISTORY[tostring(item)]
  local last = type(posts) == "table" and posts[#posts]
  local prices = Auctionator and Auctionator.API and Auctionator.API.v1
  for _, one in ipairs({chardb.postedPrices and chardb.postedPrices[item] or 0, type(last) == "table" and last.price or 0,
    frame.housePrice(prices, frame.auctionatorLoaded(), item, house) or 0}) do
    if type(one) == "number" and one > 0 then
      local asUnit, asTotal = math.abs(math.log(raw / one)), math.abs(math.log(raw / quantity / one))
      local near = math.min(asUnit, asTotal)
      -- One reading must be within three times the known price and clearly closer than the other.
      if near <= math.log(3) and near * 2 <= math.max(asUnit, asTotal) then
        if asUnit < asTotal then return raw * quantity, raw end
        return raw, math.floor(raw / quantity + 0.5)
      end
    end
  end
  return raw, nil
end

-- Rows saved by 0.4.53 and earlier divided every buyout by the stack size. Read them again.
function frame.repriceAuctions()
  for _, lot in ipairs(chardb.auctionLots or {}) do
    if not lot.total and lot.buyout then
      lot.buyout, lot.unitBuyout = frame.auctionPrice(lot.item, lot.quantity, lot.buyout, lot.house)
      lot.total = lot.unitBuyout ~= nil or nil
    end
  end
  if chardb.auctionsRepriced then return end
  chardb.auctionsRepriced = true
  for market, house in pairs(chardb.auctions or {}) do
    for _, row in ipairs(house.items or {}) do
      if row.buyout then row.buyout, row.unitBuyout = frame.auctionPrice(row.item, row.quantity, row.buyout, market) end
    end
  end
end

function frame.watchPosts()
  if not (hooksecurefunc and C_AuctionHouse and C_AuctionHouse.PostCommodity) then return end
  hooksecurefunc(C_AuctionHouse, "PostCommodity", function(location, _, _, unitPrice)
    local id = api(C_Item and C_Item.GetItemID, location)
    if type(id) ~= "number" or type(unitPrice) ~= "number" then return end
    chardb.postedPrices = chardb.postedPrices or {}
    chardb.postedPrices[id] = unitPrice
  end)
end

local function readOwned(event)
  local modern = not not modernOwned()
  if not openAuction or event ~= (modern and "OWNED_AUCTIONS_UPDATED" or "AUCTION_OWNED_LIST_UPDATE") then return end
  if not modern and not (GetNumAuctionItems and GetAuctionItemInfo and GetAuctionItemTimeLeft) then return end
  local items, sold, at = {}, {}, time()
  local statuses = Enum and Enum.AuctionStatus
  local partial = modern and C_AuctionHouse.HasFullOwnedAuctionResults
    and frame.fetch("C_AuctionHouse.HasFullOwnedAuctionResults") == false
  local function secret(v) return issecretvalue and issecretvalue(v) end
  local count
  if modern then count = C_AuctionHouse.GetNumOwnedAuctions() else count = GetNumAuctionItems("owner") end
  if secret(count) or type(count) ~= "number" then return end
  for i = 1, count do
    local id, quantity, buyout, bid, bucket, name, auctionID, soldRow, active
    if modern then
      local info = api(C_AuctionHouse.GetOwnedAuctionInfo, i)
      local key = not secret(info) and info and info.itemKey
      if secret(key) or not key or secret(info.status) or info.status == nil or secret(info.auctionID) then
        partial = true -- A cache hole does not invalidate a sale in another slot.
      else
        soldRow = info.status == (statuses and statuses.Sold or 1)
        active = info.status == (statuses and statuses.Active or 0)
        id, quantity, auctionID = frame.number(key.itemID), frame.number(info.quantity), info.auctionID
        if secret(info.bidAmount) or secret(info.buyoutAmount) then
          -- A sale ID can be matched again when its amount becomes readable.
          if active or not auctionID then partial, active, soldRow = true, false, false end
        else
          buyout, bid = info.buyoutAmount, info.bidAmount
        end
        if id then name = auctionItemName(id) end
        local seconds = frame.number(info.timeLeftSeconds)
        if seconds then bucket = seconds < 1800 and 1 or seconds < 7200 and 2 or seconds < 43200 and 3 or 4 end
      end
    else
      local label, _, count, _, _, _, _, _, _, total, offer, _, _, _, _, saleStatus, item = GetAuctionItemInfo("owner", i)
      if secret(saleStatus) or secret(item) or secret(count) or secret(total) or secret(offer) then return end
      soldRow = saleStatus == 1 -- Classic Era FrameXML's GetAuctionItemInfo("owner") saleStatus
      active = not soldRow
      id = item or (GetAuctionItemLink and itemIDFromLink(GetAuctionItemLink("owner", i)))
      name, quantity, buyout, bid = label, count, total, offer
      if active then bucket = GetAuctionItemTimeLeft("owner", i) end
    end
    if (active or soldRow) and not (id and quantity) then
      partial = true
    elseif active and quantity > 0 then
      buyout = buyout or 0
      local total, unit = buyout, math.floor(buyout / quantity + 0.5)
      if modern then total, unit = frame.auctionPrice(id, quantity, buyout, sessionMarket) end
      items[#items + 1] = {item = id, quantity = quantity, buyout = total, unitBuyout = unit, timeLeft = bucket,
        auctionID = auctionID, bid = itemNumber(bid, 0, 2^53), name = isPlainString(name) and name or nil, observed = at}
    elseif soldRow and quantity > 0 then
      -- The winning bid takes precedence if the API also reports the original buyout.
      local gross = bid and bid > 0 and bid or (buyout and buyout > 0 and buyout or nil)
      sold[#sold + 1] = {item = id, name = isPlainString(name) and name or nil, quantity = quantity,
        gross = gross, auctionID = auctionID}
    end
  end
  if partial then
    if #sold > 0 then observeSoldRows(sold, sessionMarket, at, true) end
    frame.stageOwned(items, at)
    return
  end
  waitingForOwned, frame.pendingOwned = false, nil
  frame.storeOwned(items, sold, at)
end

-- Give the UI two seconds from the first partial update. Later updates cannot restart
-- the deadline. The timer only commits rows already read, and never queries the game.
function frame.stageOwned(items, at)
  local function key(row) return table.concat({row.item, row.quantity, row.buyout or 0}, ":") end
  local batch = frame.pendingOwned
  if not batch then
    batch = {items = {}, visit = openAuction}
    frame.pendingOwned = batch
    local previous = chardb.auctions and chardb.auctions[sessionMarket]
    local ids = chardb.ownedKeys and chardb.ownedKeys[sessionMarket]
    local bids = chardb.auctionBids and chardb.auctionBids.own[sessionMarket]
    local oldBids = {}
    for _, bid in ipairs(bids and bids.row[1] or {}) do
      local key = table.concat(bid, ":", 1, 3)
      oldBids[key] = oldBids[key] or {}
      table.insert(oldBids[key], bid[4])
    end
    for i, row in ipairs(previous and previous.items or {}) do
      local saved = ids and ids[i]
      local bid = saved and saved.bid
      if not saved and oldBids[key(row)] then bid = table.remove(oldBids[key(row)]) end
      batch.items[i] = {item = row.item, quantity = row.quantity, buyout = row.buyout, unitBuyout = row.unitBuyout,
        timeLeft = row.timeLeft, auctionID = saved and saved.id, bid = bid}
    end
    C_Timer.After(2, function() if frame.pendingOwned == batch then pcall(frame.flushOwned) end end)
  end
  batch.at = at
  -- Match equal stacks once each on older saves without IDs. Distinct auction IDs
  -- stay distinct even when successive pages contain identical listings.
  local byID, byStack = {}, {}
  for i, row in ipairs(batch.items) do
    if row.auctionID then byID[row.auctionID] = i
    else
      local k = key(row)
      byStack[k] = byStack[k] or {}
      table.insert(byStack[k], i)
    end
  end
  for _, row in ipairs(items) do
    local stack = byStack[key(row)]
    local i = byID[row.auctionID] or stack and table.remove(stack) or #batch.items + 1
    if row.auctionID then byID[row.auctionID] = i end
    batch.items[i] = row
  end
end

function frame.flushOwned()
  local batch = frame.pendingOwned
  frame.pendingOwned = nil
  if batch and batch.visit == openAuction then frame.storeOwned(batch.items, nil, batch.at, true) end
end

function frame.storeOwned(items, sold, at, partial)
  local bids, bidsFull, keys, observed = {}, partial and 0 or nil, {}, false
  local previous = chardb.auctions and chardb.auctions[sessionMarket]
  -- With no previous list and no readable listings, even an empty bid list is unknown.
  if partial and not previous and #items == 0 then return end
  local carried
  table.sort(items, function(a, b)
    if a.item ~= b.item then return a.item < b.item end
    if a.quantity ~= b.quantity then return a.quantity < b.quantity end
    if a.buyout ~= b.buyout then return a.buyout < b.buyout end
    return (a.timeLeft or 0) < (b.timeLeft or 0)
  end)
  for i, row in ipairs(items) do
    if row.bid then
      if #bids < 100 then bids[#bids + 1] = {row.item, row.quantity, row.buyout, row.bid} else bidsFull = 0 end
    end
    if row.observed then observed = true else carried = true end
    keys[i] = {id = row.auctionID, bid = row.bid}
  end
  -- IDs stay local, aligned with the sorted snapshot. Never include them in the upload.
  chardb.ownedKeys = chardb.ownedKeys or {}
  chardb.ownedKeys[sessionMarket] = keys
  table.sort(bids, function(a, b)
    for i = 1, 4 do if a[i] ~= b[i] then return a[i] < b[i] end end
    return false
  end)
  local oldBids = chardb.auctionBids and chardb.auctionBids.own[sessionMarket]
  local confirmed = not partial and oldBids and oldBids.partial
  if frame.saveBids then frame.saveBids("own", sessionMarket, {bids, bidsFull}, partial) end
  if partial and not observed then return end
  if not partial then frame.repriceAuctions() end
  local houses = chardb.auctions or {}
  chardb.auctions = houses
  local lots, seen, previousLots = {}, {}, {}
  local function lotKey(row, house) return table.concat({house, row.item, row.quantity, row.unitBuyout or "?" .. (row.buyout or 0)}, ":") end
  for _, row in ipairs(chardb.auctionLots or {}) do previousLots[lotKey(row, row.house)] = row end
  local function keep(row, house, observed)
    local key = lotKey(row, house)
    if seen[key] or #lots >= RESULT_LIMIT or observed < at - LOT_LOOKBACK then return end
    seen[key] = true
    local old = previousLots[key]
    if old and old.at < at - LOT_LOOKBACK then old = nil end
    lots[#lots + 1] = {item = row.item, quantity = row.quantity, buyout = row.buyout, unitBuyout = row.unitBuyout,
      total = row.unitBuyout ~= nil or nil, house = house, at = observed, firstSeen = old and (old.firstSeen or old.at) or observed,
      name = row.name or (old and old.name)}
  end
  for _, row in ipairs(items) do
    if row.observed then keep(row, sessionMarket, row.observed) end
    row.auctionID, row.bid, row.name, row.observed = nil, nil, nil, nil
  end
  for _, row in ipairs(chardb.auctionLots or {}) do keep(row, row.house, row.at) end
  chardb.auctionLots = lots
  if sold then observeSoldRows(sold, sessionMarket, at) end
  if previous and not confirmed and json(previous.items) == json(items) then return end
  -- There is only one house timestamp. Never date an unseen listing as freshly read.
  houses[sessionMarket] = {at = carried and previous.at or at, items = items}
  emit("auctions", {houses = houses})
end

local function auctionSubject(template, subject)
  if not template or not subject then return false end
  local pattern = template:gsub("%%%d+%$s", "%%s"):gsub("([^%w])", "%%%1"):gsub("%%%%s", ".+")
  return subject:match("^" .. pattern .. "$") ~= nil
end

local function resultHouse(row)
  local house, listedAt = row.house or "house-unknown", nil
  for _, lot in ipairs(chardb.auctionLots or {}) do
    local listed = lot.buyout or lot.unitBuyout * lot.quantity
    if (not row.house or lot.house == row.house) and lot.at >= row.at - LOT_LOOKBACK
      and lot.item == row.item and lot.quantity == row.quantity
      and (not row.gross or listed == row.gross or (not lot.total and listed * lot.quantity == row.gross)) then
      if listedAt and house ~= lot.house then return "house-unknown" end
      house, listedAt = lot.house, math.max(listedAt or 0, lot.at)
    end
  end
  return house, listedAt
end

local function invoiceItemID(name)
  local id = C_Item and C_Item.GetItemInfoInstant and C_Item.GetItemInfoInstant(name)
  if id then return id end
  local getName = C_Item and C_Item.GetItemNameByID or GetItemInfo
  if not getName then return end
  for _, lot in ipairs(chardb.auctionLots or {}) do
    if getName(lot.item) == name then
      if id and id ~= lot.item then return nil end
      id = lot.item
    end
  end
  return id
end

-- GetInboxItem returns name, itemID, texture, count, quality, canUse on current clients and
-- name, texture, count, quality, canUse on older ones.
local function inboxAttachment(mail, slot)
  local name, a, b, c, d = api(GetInboxItem, mail, slot)
  if not name then return end
  local id, count
  if type(d) == "boolean" then count = b else id, count = type(a) == "number" and a or nil, c end
  id = id or itemIDFromLink(api(GetInboxItemLink, mail, slot)) or invoiceItemID(name)
  return id, type(count) == "number" and count > 0 and count or 1, name
end

local function emitAuctionResults(owner)
  local items, deposits = {}, {}
  for _, entry in ipairs(db.auctionResults or {}) do
    if entry.owner == owner then items[#items + 1] = entry.result end
  end
  for _, entry in ipairs(chardb.pendingAuctionDeposits or {}) do deposits[#deposits + 1] = entry.result end
  emit("auctionResults", {items = items, pendingDeposits = deposits})
end

local function readAuctionMail()
  if not (mailboxOpen and GetInboxNumItems and GetInboxHeaderInfo and GetInboxInvoiceInfo) then return end
  local at, owner, used = time(), characterKey(), {}
  local records = db.auctionResults or {}
  local deposits, usedDeposits = {}, {}
  -- Forever 1.60.1.71619 AuctionHouse (wago.tools). IDs 109 and 122 share the generic sender.
  local returnHouses = {
    ["Blackwater Auction House"] = "neutral", ["黑水拍卖行"] = "neutral",
    ["Stormwind Auction House"] = "faction", ["暴风城拍卖行"] = "faction",
    ["Alliance Auction House"] = "faction", ["联盟拍卖行"] = "faction",
    ["Darnassus Auction House"] = "faction", ["达纳苏斯拍卖行"] = "faction",
    ["Undercity Auction House"] = "faction", ["幽暗城拍卖行"] = "faction",
    ["Thunder Bluff Auction House"] = "faction", ["雷霆崖拍卖行"] = "faction",
    ["Horde Auction House"] = "faction", ["部落拍卖行"] = "faction",
  }
  for i = 1, GetInboxNumItems() do
    local _, _, sender, subject, money, _, days, _, _, returned, _, canReply, gm = GetInboxHeaderInfo(i)
    if type(days) == "number" and days > 0 and not (returned or canReply or gm) then
      local invoice, name, _, bid, buyout, deposit, cut, _, _, _, count = GetInboxInvoiceInfo(i)
      local row
      local expired = auctionSubject(AUCTION_EXPIRED_MAIL_SUBJECT, subject)
      local cancelled = auctionSubject(AUCTION_REMOVED_MAIL_SUBJECT, subject)
      if (expired or cancelled) and GetInboxItem then
        local id, quantity, itemName = inboxAttachment(i, 1)
        if itemName then
          row = {status = expired and "expired" or "cancelled", item = id, name = itemName,
            house = type(sender) == "string" and returnHouses[sender:gsub("%s+", " ")] or nil,
            quantity = quantity, depositLost = deposit}
        end
      elseif invoice == "buyer" or auctionSubject(AUCTION_WON_MAIL_SUBJECT, subject) then
        local id, quantity, itemName = inboxAttachment(i, 1)
        itemName = itemName or name
        if itemName then
          -- The buyer invoice displays bid as Amount Paid. A listed buyout alone is not a receipt.
          local paid = invoice == "buyer" and type(bid) == "number" and bid > 0 and bid or nil
          row = {status = "bought", item = id or invoiceItemID(itemName), name = itemName, pricePaid = paid,
            quantity = type(count) == "number" and count > 0 and count or quantity}
        end
      elseif invoice == "seller" and name then
        local gross = bid and bid > 0 and bid or buyout
        local net = money and money > 0 and money or (gross and deposit and cut and gross + deposit - cut)
        row = {status = "sold", item = invoiceItemID(name), name = name, quantity = count, gross = gross,
          depositReturned = deposit, cut = cut, net = net}
      elseif invoice == "seller_temp_invoice" and name and type(deposit) == "number" and deposit >= 0 then
        -- The temporary invoice can quote the deposit but does not deliver any gold.
        local gross = bid and bid > 0 and bid or buyout
        local key, expires = json({name, count or 0, gross or 0, deposit}), at + days * 86400
        local entry
        for _, previous in ipairs(chardb.pendingAuctionDeposits or {}) do
          if not usedDeposits[previous] and previous.key == key and math.abs(previous.expires - expires) <= 120 then
            entry = previous
            break
          end
        end
        entry = entry or {key = key, expires = expires, result = {item = invoiceItemID(name), name = name,
          quantity = count, gross = gross, depositReturned = deposit, at = at}}
        usedDeposits[entry] = true
        deposits[#deposits + 1] = entry
      end
      if row then
        -- No stable mail ID. Match by item and inferred expiration, one record per visible letter.
        local bought = row.status == "bought"
        local key = json({row.status, row.name, not bought and row.quantity or 0, row.gross or 0})
        local expires = at + days * 86400
        local match, distance
        for _, entry in ipairs(records) do
          local previous = entry.result
          if not used[entry] and entry.owner == owner and entry.key == key
            and (not bought or ((not previous.pricePaid or not row.pricePaid or previous.pricePaid == row.pricePaid)
              and (not previous.quantity or not row.quantity or previous.quantity == row.quantity))) then
            local delta = math.abs(entry.expires - expires)
            if delta <= 120 and (not distance or delta < distance) then match, distance = entry, delta end
          end
        end
        if not match then
          row.at = at
          if (row.status == "sold" or bought) and days <= 30 then
            row.deliveredAt = math.floor(expires - AUCTION_MAIL_LIFETIME + 0.5)
          end
          if bought then row.house = "house-unknown"
          else row.house, row.seenListedAt = resultHouse(row) end
          match = {owner = owner, key = key, expires = expires, result = row}
          records[#records + 1] = match
        elseif row.house and match.result.house == "house-unknown" then
          match.result.house = row.house
        elseif bought then
          match.result.item = match.result.item or row.item
          match.result.quantity = match.result.quantity or row.quantity
          match.result.pricePaid = match.result.pricePaid or row.pricePaid
        end
        used[match] = true
      end
    end
  end
  while #records > RESULT_LIMIT do table.remove(records, 1) end
  db.auctionResults = records
  chardb.pendingAuctionDeposits = deposits
  chardb.auctionInboxSeen = true
  emitAuctionResults(owner)
end

-- Account characters seen by this addon, keyed "Name-Realm". Mail from one of them keeps its sender name.
local function rememberCharacters()
  db.characters = type(db.characters) == "table" and db.characters or {}
  db.characters[characterKey()] = true
  for _, entry in ipairs(db.auctionResults or {}) do
    if type(entry.owner) == "string" then db.characters[entry.owner] = true end
  end
  for _, entry in pairs(db.last or {}) do
    if type(entry) == "table" and type(entry.owner) == "string" then db.characters[entry.owner] = true end
  end
end

-- Helpers file two characters with one first name under the same ID. A random token tells them apart. The GUID that
-- finds it again after a rename or a copied folder stays in this file, like the names. Neither is ever sent.
function frame.ownerRecord()
  local guid = api(UnitGUID, "player")
  if not isPlainString(guid) or guid == "" then return end
  local function valid(token) return type(token) == "string" and #token == 24 and token:match("^[0-9a-f]+$") end
  db.owners = type(db.owners) == "table" and db.owners or {}
  local mine = db.owners[guid]
  local function taken(token)
    for id, row in pairs(db.owners) do if id ~= guid and type(row) == "table" and row.token == token then return true end end
  end
  -- A copied character folder brings another character's counter with it. Start a new one.
  if chardb.installationId and taken(chardb.installationId) then chardb.installationId = nil end
  if type(mine) ~= "table" or not valid(mine.token) then
    local token = chardb.installationId
    if not valid(token) then
      local parts = {}
      for i = 1, 6 do parts[i] = string.format("%04x", math.random(0, 65535)) end
      token = table.concat(parts)
    end
    mine = { token = token }
    db.owners[guid] = mine
  end
  -- The surname can be missing for a moment. characterKey then uses the realm group, which names nobody.
  local first, surname = UnitFullName("player")
  local group = GetRealmName() or ""
  local readable = isPlainString(surname) and surname ~= ""
  if readable then
    local key = characterKey()
    for id, row in pairs(db.owners) do
      -- The same full name under another GUID is this character after a transfer.
      if id ~= guid and type(row) == "table" and row.name == key and valid(row.token) then
        mine.token = row.token
        db.owners[id] = nil
      end
    end
    mine.name = key
  elseif not mine.name then mine.name = characterKey() end
  if group ~= "" then mine.group = group end
  local named, siblings, open = {}, {}, nil
  for id, row in pairs(db.owners) do
    if type(row) == "table" and type(row.name) == "string" then
      named[row.name] = true
      -- Helpers give each realm group its own ID, so the same name in another group is no namesake.
      if id ~= guid and valid(row.token) and row.name:match("^([^%-]+)") == first
        and not (row.group and mine.group and row.group ~= mine.group) then siblings[#siblings + 1] = row.token end
    end
  end
  -- Seen by an older addon, and not logged in since.
  for key in pairs(db.characters or {}) do
    local name, realm = tostring(key):match("^([^%-]+)%-(.*)$")
    if readable and name == first and not named[key] and realm ~= group and realm ~= group:gsub("[%s%-]", "") then open = true end
  end
  table.sort(siblings)
  while #siblings > 8 do table.remove(siblings) end
  frame.login = { token = mine.token, since = frame.since }
  return { token = mine.token, since = frame.since, siblings = siblings[1] and siblings or nil, open = open }
end

local function ownCharacter(sender)
  if type(sender) ~= "string" or sender == "" then return end
  local name, realm = sender:match("^([^%-]+)%-?(.*)$")
  if not name then return end
  local _, myRealm = UnitFullName("player")
  if realm == "" then realm = (myRealm and myRealm ~= "") and myRealm or GetRealmName() end
  if db.characters and db.characters[name .. "-" .. realm] then return name end
end

-- Kind of an inbox letter. Auction kinds need a letter nobody can reply to, so a player cannot fake one by subject.
local function mailKind(sender, subject, canReply, isGM, invoice)
  if isGM then return "system" end
  if not canReply then
    if invoice == "seller" or invoice == "seller_temp_invoice" then return "auction_sold" end
    if invoice == "buyer" then return "auction_won" end
    for _, row in ipairs({ { AUCTION_EXPIRED_MAIL_SUBJECT, "auction_expired" }, { AUCTION_REMOVED_MAIL_SUBJECT, "auction_cancelled" },
      { AUCTION_OUTBID_MAIL_SUBJECT, "auction_outbid" }, { AUCTION_WON_MAIL_SUBJECT, "auction_won" },
      { AUCTION_SOLD_MAIL_SUBJECT, "auction_sold" } }) do
      if auctionSubject(row[1], subject) then return row[2] end
    end
  end
  local own = ownCharacter(sender)
  if own then return "own_character", own end
  return canReply and "player" or "system"
end

-- Read-only snapshot of the visible inbox: attachments, money, COD and expiry per letter.
-- Never stores letter text; other players' names and all subjects are dropped here.
local function collectMail()
  if not (GetInboxNumItems and GetInboxHeaderInfo) then return nil, "no inbox API" end
  local shown, total = frame.fetch("GetInboxNumItems")
  if not frame.number(shown) then return nil, "unsure" end
  local slots = tonumber(ATTACHMENTS_MAX_RECEIVE) or 12
  local mails, unresolved = {}, 0
  for i = 1, shown do
    local _, _, sender, subject, money, cod, days, hasItem, _, returned, _, canReply, isGM = GetInboxHeaderInfo(i)
    local invoice = GetInboxInvoiceInfo and api(GetInboxInvoiceInfo, i)
    local kind, from = mailKind(sender, subject, canReply, isGM, invoice)
    local items = {}
    if hasItem then
      for slot = 1, slots do
        local id, count = inboxAttachment(i, slot)
        if id then items[#items + 1] = { id, count }
        elseif count then unresolved = unresolved + 1 end
      end
    end
    money = type(money) == "number" and money > 0 and money or nil
    cod = type(cod) == "number" and cod > 0 and cod or nil
    if #items > 0 or money or cod then
      mails[#mails + 1] = { kind = kind, from = from, money = money, cod = cod, returned = returned and true or nil,
        days = type(days) == "number" and math.floor(days * 100) / 100 or nil, items = #items > 0 and items or nil }
    end
  end
  return { shown = shown, total = math.max(tonumber(total) or shown, shown),
    unresolved = unresolved > 0 and unresolved or nil, mails = mails }
end

-- Full scans belong to the visit that received the list. Never attach a working
-- buffer (or any of the original auction tuples) to SavedVariables' ahVisits.
local auctionScan = {}
do
  local visit, closed
  local busy = {} -- work spread over frames. Logout runs the rest of it at once.
  local function secret(v)
    return issecretvalue and issecretvalue(v)
  end
  local function positive(v)
    return not secret(v) and type(v) == "number" and v > 0 and v < math.huge
  end
  -- Calls step once per frame until it returns nothing, then done. With `now` everything runs before this returns.
  local function sliced(step, done, now)
    local hurry
    local function tick()
      if not busy[hurry] then return end
      local ok, more = pcall(step)
      while now and ok and more do ok, more = pcall(step) end
      if ok and more then C_Timer.After(0, tick); return end
      busy[hurry] = nil
      done(now)
    end
    function hurry() now = true; tick() end
    busy[hurry] = true
    if now then tick() else C_Timer.After(0, tick) end
  end

  -- Bound JSON and log work too. Prepare every part before sending the first,
  -- then use one sequence and timestamp even if other records interleave.
  -- At logout no timer runs again, so `now` writes every part before returning.
  local function publish(v, scan, now)
    if not scan or scan.at <= (db.lastAuctionScanAt or 0) or not db.sinks.clog then return end
    if v.writing then v.queued = scan; return end
    v.writing = scan.at
    local items, total = #scan.items, #scan.items + #scan.ref
    local size = total > 512 and 1600 or CHUNK
    local parts, index, tail = {}, 1, '{"at":' .. scan.at .. ',"items":['
    local beginRef = '],"market":"' .. v.market .. '","ref":['
    local record, sentAt, part
    -- An item that needed a retry can change position on a repeat notification.
    -- Compare by item ID during Auctionator's cooldown, ignoring order and time.
    local same = v.sent and scan.at - v.sent.at < 900 and v.sent.total == total
    local encoded = not v.close and {}
    local function sent() if scan.listing then v.listedAt = scan.at else v.batchAt = scan.batch and scan.at or v.batchAt end end
    local function step()
      if not record then
        local out = {tail}
        for i = index, math.min(index + 199, total) do
          if i == items + 1 then out[#out + 1] = beginRef
          elseif i > 1 then out[#out + 1] = "," end
          local row = scan.items[i] or scan.ref[i - items]
          local body = json(row)
          if same and v.sent.rows[row[1]] ~= body then same = false end
          if encoded then encoded[row[1]] = body end
          out[#out + 1] = body
          index = i + 1
        end
        if index > total then
          if same then sent(); return end
          if #scan.ref == 0 then out[#out + 1] = beginRef end
          out[#out + 1] = scan.unresolved and '],"unresolved":' .. scan.unresolved .. '}' or "]}"
        end
        local batch = chunks(table.concat(out), size)
        if index <= total then tail = table.remove(batch) end
        for _, chunk in ipairs(batch) do parts[#parts + 1] = chunk end
        if #parts > 4096 then return end -- never send a truncated book
        if index <= total then return true end
        seq = seq + 1
        record, sentAt, part = seq, time(), 1
      end
      for i = part, math.min(part + 31, #parts) do
        if not writePart("clog", record, "ahScan", i, #parts, sentAt, parts[i]) then return end
        part = i + 1
      end
      if part <= #parts then return true end
      db.lastAuctionScanAt = math.max(db.lastAuctionScanAt or 0, scan.at)
      v.sent = {at = scan.at, total = total, rows = encoded}
      sent()
      if not now and type(addon) == "table" and addon.scanned then pcall(addon.scanned) end
    end
    sliced(step, function(hurry)
      local queued = v.queued
      v.writing, v.queued = nil, nil
      if queued then publish(v, queued, hurry) end
    end, now)
  end

  -- DungeonsForeverProf stores a batch only when its scan is complete. It reads the same list as this file and keeps
  -- price levels for profession items only, so our own read of a list wins over its batch of that list.
  local function newestBatch(v, scan)
    local prof = type(DungeonsForeverProfDB) == "table" and DungeonsForeverProfDB.prof
    local scans = type(prof) == "table" and prof.auctionFullScans
    if type(scans) ~= "table" or not db.sinks.clog then return end
    local last, best = math.max(db.lastAuctionScanAt or 0, v.writing or 0, v.queued and v.queued.at or 0, v.batchAt or 0), nil
    local listed = math.max(v.listedAt or 0, scan and scan.listing and scan.at or 0)
    -- Only a list that arrived after our own read can be a newer one.
    if listed > 0 and (v.changedAt or 0) <= listed then return end
    for _, batch in pairs(scans) do
      if type(batch) == "table" and not secret(batch.c) and (batch.c == true or batch.c == 1)
          and positive(batch.completedAt) and batch.completedAt >= v.open and batch.completedAt <= (v.close or time())
          and batch.completedAt > last and (positive(batch.t) and batch.t or batch.completedAt) > listed
          and (v.tries and v.tries[batch.completedAt] or 0) < 3
          -- Auctionator's quick scan has no price levels, so it replaces a batch only after 15 minutes.
          and not (scan and not scan.listing and scan.at - batch.completedAt >= 900) then
        best, last = batch, batch.completedAt
      end
    end
    return best
  end

  -- Copies a batch, a few hundred items per frame. Calls done without a scan when the batch changed meanwhile.
  local function copyBatch(v, batch, done, now)
    local at, scan, covered = batch.completedAt, {items = {}, ref = {}, batch = true}, {}
    local fields, field, key = {"items", "ref"}, 1, nil
    v.tries = v.tries or {}
    v.tries[at] = (v.tries[at] or 0) + 1
    v.copying = true
    sliced(function()
      for _ = 1, 300 do
        local rows, row = batch[fields[field]], nil
        if type(rows) == "table" then key, row = next(rows, key) else key = nil end
        if key == nil then
          field = field + 1
          if not fields[field] then
            if (batch.c == true or batch.c == 1) and batch.completedAt == at and #scan.items + #scan.ref > 0 then scan.at = at end
            return
          end
        elseif positive(key) and not covered[key] and type(row) == "table" and positive(row.p) and positive(row.q) then
          local depth, levels = {}, type(row.d) == "table" and row.d or {}
          for i = 1, 5 do
            local level = levels[i]
            if type(level) ~= "table" or not positive(level[1]) or not positive(level[2]) then break end
            depth[i] = {level[1], level[2]}
          end
          if #depth > 0 then scan.items[#scan.items + 1] = {key, depth[1][1], depth[1][2], row.q, row.p, depth}
          else scan.ref[#scan.ref + 1] = {key, row.p, row.q} end
          covered[key] = true
        end
      end
      return true
    end, function(hurry)
      v.copying = nil
      done(scan.at and scan, hurry)
    end, now)
  end

  local function finish(v, now)
    if v.copying or v.reading and not now then return end
    local scan = v.ready
    v.ready = nil
    if v.close and visit == v then visit = nil end
    local ok, batch = pcall(newestBatch, v, scan)
    if scan or ok and batch then v.failed = nil
    elseif v.failed and (v.close or now) then frame.readFailed(v.failed); v.failed = nil end
    if not ok or not batch then publish(v, scan, now); return end
    copyBatch(v, batch, function(copy, hurry)
      if copy then v.fullAt = math.max(v.fullAt or 0, copy.at) end
      publish(v, copy or scan, hurry)
      finish(v, hurry) -- the window may have closed, or another scan ended, during the copy
    end, now)
  end

  -- The rows read so far still hold gear. Half a list or more is worth a record that says how much of it was read.
  local function gearLeft(v, scan, reason)
    local gear = scan.gear
    if not gear or #gear.list + #gear.late == 0 then return end
    local part = math.floor((scan.done or 0) * 100 / scan.listed)
    if part >= 50 then
      frame.gearRun(frame.gearStart, {at = time(), gear = gear, part = math.min(part, 99)}, v.market)
    else
      emit("error", {kind = "gearListings", err = "list_lost", stage = "scan", detail = reason .. " at " .. part .. "%"}, true)
      -- The gear of an earlier scan can still be in work.
      if v.market == "faction" and not frame.gearJob then pcall(frame.gearTell, {at = time(), part = part}, "lost", reason) end
    end
    scan.gear = nil
  end

  local function lost(v, scan, reason, read)
    if scan and scan.listed then
      gearLeft(v, scan, v.close and reason == "changed" and "closed" or reason)
      if scan.gearOnly then return end -- the prices of this list went out with a batch
      v.failed = {kind = "scan", house = v.market, at = time(), listed = scan.listed, read = read or 0, reason = v.close and reason == "changed" and "closed" or reason}
    end
  end

  -- Runs slice once per frame, or after the delay it returns. At logout scan.hurry does the rest at once.
  local function read(v, scan, slice)
    local function step(now)
      if v.reading ~= scan then return end
      local ok, delay, reason, count = pcall(slice, now)
      while now and ok and delay do ok, delay, reason, count = pcall(slice, now) end
      if ok and delay then C_Timer.After(delay, function() step() end); return end
      if not scan.at then lost(v, scan, ok and reason or "changed", count) end
      v.reading = nil
      pcall(finish, v, now)
    end
    v.reading = scan -- a replacement list invalidates every queued slice of the old one
    function scan.hurry() step(true) end
    C_Timer.After(0, function() step() end)
  end

  -- A batch comes without an event, so the timer of an open window looks for one.
  local function look(v)
    local reading = v.reading
    if reading then
      -- Our own read of the same list is the better one. Give it five more seconds.
      local batch = newestBatch(v)
      if not batch or time() - batch.completedAt < 5 then return end
      v.reading = nil
      finish(v)
      -- The batch has no links, so our read goes on for the gear.
      if reading.began <= batch.completedAt then reading.gearOnly = true end
      v.reading = reading
    else finish(v) end
  end

  -- Slot 4 counts *all* buyout units, including levels discarded from the top five.
  local function add(scan, id, count, price)
    local row = scan.byID[id]
    if not row then
      row = {id, price, count, 0, price, {}}
      scan.items[#scan.items + 1], scan.byID[id] = row, row
    end
    row[4] = row[4] + count
    local depth = row[6]
    for i = 1, 5 do
      if not depth[i] or price < depth[i][1] then
        table.insert(depth, i, {price, count})
        depth[6] = nil
        break
      elseif price == depth[i][1] then
        depth[i][2] = depth[i][2] + count
        break
      end
    end
    row[2], row[3], row[5] = depth[1][1], depth[1][2], depth[1][1]
  end

  local function readRow(scan, i)
    -- GetReplicateItemInfo has 18 returns. The generic api() helper stops at 16.
    local _, _, count, _, usable, _, _, _, _, buyout, _, _, _, _, _, _, id, ready = C_AuctionHouse.GetReplicateItemInfo(i)
    if secret(count) or secret(buyout) or secret(id) or secret(ready) then return end
    if not count and not id and not buyout then return false end -- stale size after close
    if scan.every and i % scan.every == 0 and positive(id) and positive(count) and positive(buyout) then scan.probe[i] = id .. ":" .. count .. ":" .. buyout end
    if buyout == 0 or count == 0 or (ready and not buyout) then return end
    if not positive(id) then
      local link = api(C_AuctionHouse.GetReplicateItemLink, i)
      if secret(link) then return end
      id = itemIDFromLink(link)
    end
    -- hasAllInfo is false until the client has cached the item's name. Its ID, count and buyout are already there.
    if not positive(id) or not count or (ready == false and not positive(buyout)) then
      if positive(id) then
        local exists = api(C_Item and C_Item.DoesItemExistByID, id)
        if not secret(exists) and exists == false then return end
      end
      scan.pending[#scan.pending + 1] = i -- let the scanning addon warm the item cache
    elseif positive(count) and positive(buyout) then
      add(scan, id, count, buyout / count)
      if ready == false then usable = nil end -- not known before the item is loaded
      pcall(frame.gearSeen, scan, id, count, buyout / count, usable, i)
    end
  end

  -- The client repeats the notification while item data loads. Starting over each time would never finish a large list,
  -- so rows spread over the part already read decide whether this is still the same list.
  local function sameList(scan)
    if not scan.done then return true end -- nothing was read yet
    local found = false
    for i, old in pairs(scan.probe) do
      local _, _, count, _, _, _, _, _, _, buyout, _, _, _, _, _, _, id = C_AuctionHouse.GetReplicateItemInfo(i)
      if not (positive(id) and positive(count) and positive(buyout)) or id .. ":" .. count .. ":" .. buyout ~= old then return false end
      found = true
    end
    return found
  end

  function auctionScan.update()
    if not openAuction then
      -- A notification after close can replace a buffer even at the same size.
      if visit then lost(visit, visit.reading, "closed"); visit.reading = nil; finish(visit) end
      return
    end
    if not db.sinks.clog or not (C_Log and C_Log.LogMessage and C_AuctionHouse) then return end
    local n = api(C_AuctionHouse.GetNumReplicateItems)
    local at = time()
    if visit and positive(n) then visit.changedAt = at end
    if not positive(n) or n % 1 ~= 0 or at <= (db.lastAuctionScanAt or 0) then return end
    local v = visit
    if (v.ready and at <= v.ready.at) or (v.writing and at <= v.writing) then return end
    if v.reading and v.reading.listing and v.reading.listed == n and api(sameList, v.reading) then return end
    -- It goes on after the list was read, for every item that the gear reader loads. Reading the same list again would
    -- replace that work each time, and it would never finish. The game gives a new list after 15 minutes at the earliest.
    if not v.reading and v.listRead and v.listRead.listed == n and at - v.listRead.at < 900 and api(sameList, v.listRead) then return end
    local scan = {items = {}, ref = {}, byID = {}, pending = {}, listing = true, began = at, listed = n, probe = {}, every = math.ceil(n / 32)}
    local indices, index, limit, retries = nil, 1, n, 0
    local function slice(now)
      local current, from = C_AuctionHouse.GetNumReplicateItems(), index
      if secret(current) or current ~= n then return nil, "changed" end
      -- At least 250 rows a frame, and up to 1,000 while they take less than 4 ms.
      local started = api(debugprofilestop)
      for i = index, math.min(index + (started and 999 or 249), limit) do
        if readRow(scan, indices and indices[i] or i - 1) == false then return nil, "changed" end
        index = i + 1
        if started and (i % 50 == 0) and index - from >= 250 and (api(debugprofilestop) or math.huge) - started > 4 then break end
      end
      if not indices then scan.done = index - 1 end
      if index <= limit then return 0 end
      local unresolved = #scan.pending
      scan.done = n - unresolved
      if unresolved > 0 and retries < (now and 1 or 8) then
        indices, index, limit, retries = scan.pending, 1, unresolved, retries + 1
        scan.pending = {}
        return 0.25
      end
      -- At least 95% of the original listings must resolve, including late cache hits.
      if unresolved * 100 > n * 5 then return nil, "unreadable", n - unresolved end
      if #scan.items > 0 then
        scan.unresolved = unresolved > 0 and unresolved or nil
        scan.at, scan.byID, scan.pending = time(), nil, nil
        v.listRead = {at = scan.at, listed = n, done = scan.done, probe = scan.probe}
        if not scan.gearOnly then
          v.ready = scan
          v.fullAt = scan.at
        end
        frame.gearRun(frame.gearStart, scan, v.market)
      end
    end
    read(v, scan, slice)
  end

  -- Auctionator's default full scan browses every item instead of downloading every listing. Its completed
  -- result has the lowest unit price and total quantity per item, so slot 3 (units at the lowest price) is
  -- 0 for unknown and there are no price levels. A listing scan from the last 15 minutes says more: keep it.
  function auctionScan.summary(rows)
    -- Auctionator reports the end after it has stored every price, some frames later. The window can be closed by then.
    local v = visit or closed and time() - closed.close <= 30 and closed
    if not v or v.reading or type(rows) ~= "table" then return end
    if not db.sinks.clog or not (C_Log and C_Log.LogMessage) then return end
    if v.fullAt and time() - v.fullAt < 900 then return end
    local scan, byID, index, total = {items = {}, ref = {}, began = time()}, {}, 1, #rows
    local function slice()
      for i = index, math.min(index + 499, total) do
        local row = rows[i]
        local id = type(row) == "table" and type(row.itemKey) == "table" and row.itemKey.itemID
        local price, count = row and row.minPrice, row and row.totalQuantity
        if positive(id) and positive(price) and positive(count) then
          local item = byID[id]
          if not item then
            item = {id, price, 0, 0, price, {}}
            byID[id], scan.items[#scan.items + 1] = item, item
          end
          -- Item variants (suffixes, item levels) share one row, as in a listing scan.
          if price < item[2] then item[2], item[5] = price, price end
          item[4] = item[4] + count
          pcall(frame.gearSeen, scan, id, count, price, nil, nil, row.itemKey)
        end
        index = i + 1
      end
      if index <= total then return 0 end
      if #scan.items > 0 then
        scan.at = time()
        v.ready = scan
        frame.gearRun(frame.gearStart, scan, v.market, true)
      end
    end
    read(v, scan, slice)
  end

  -- Listen once for the end of that scan. An error here would interrupt Auctionator, so none may escape.
  local listening
  local function listen()
    local bus = Auctionator and Auctionator.EventBus
    local done = bus and Auctionator.IncrementalScan and Auctionator.IncrementalScan.Events
      and Auctionator.IncrementalScan.Events.ScanComplete
    if listening or not done then return end
    listening = true
    bus:Register({ReceiveEvent = function(_, _, rows) pcall(auctionScan.summary, rows) end}, {done})
  end

  function auctionScan.open(v)
    pcall(listen)
    if visit then -- a new visit cannot safely resume an earlier visit's buffer
      lost(visit, visit.reading, "closed")
      visit.reading = nil
      if visit.ticker then visit.ticker:Cancel() end
      finish(visit)
    end
    local mine = {open = v.open, market = v.market}
    visit = mine
    if type(DungeonsForeverProfDB) == "table" and C_Timer.NewTicker then
      mine.ticker = C_Timer.NewTicker(5, function() if visit == mine and not mine.close then pcall(look, mine) end end)
    end
  end

  function auctionScan.close(at)
    if visit.ticker then visit.ticker:Cancel() end
    visit.close, closed = at, visit
    finish(visit)
  end

  -- A /reload or logout at the open auction house never closes it, and no timer runs again. Finish what is under way
  -- and write a complete scan that was not sent yet.
  function auctionScan.logout()
    local before = db.lastAuctionScanAt
    local rest = {}
    for hurry in pairs(busy) do rest[#rest + 1] = hurry end
    for _, hurry in ipairs(rest) do hurry() end
    for _, v in ipairs({visit or closed}) do if v.reading then pcall(v.reading.hurry) end end
    if visit then finish(visit, true) end
    -- The padding timer would never run: push the client's log buffer to disk now.
    if db.lastAuctionScanAt ~= before then flushPad(true) end
  end
end

local function auctionOpened()
  if openAuction then return end
  local ok, p = pcall(collectPos)
  if not ok or type(p) ~= "table" then p = {} end
  local neutral = (p.mapID and NEUTRAL_AH_MAPS[p.mapID]) or (p.zone and NEUTRAL_AH_ZONES[p.zone])
  local v = { market = neutral and "neutral" or "faction", open = time(), zone = p.zone, subzone = p.subzone,
    mapID = p.mapID, npc = dialogNpc(), who = UnitName and UnitName("player") or nil }
  -- Account-wide so the companion can match each saved full scan to the house it came from.
  db.ahVisits = db.ahVisits or {}
  table.insert(db.ahVisits, v)
  while #db.ahVisits > MAX_AH_VISITS do table.remove(db.ahVisits, 1) end
  sessionMarket = v.market
  openAuction = v
  emit("ah", v, true)
  if modernOwned() and C_AuctionHouse.QueryOwnedAuctions then
    waitingForOwned = true
    C_Timer.After(1, function()
      if openAuction == v and waitingForOwned then pcall(C_AuctionHouse.QueryOwnedAuctions, {}) end
    end)
  end
  auctionScan.open(v)
end
local function auctionClosed()
  local v = openAuction
  pcall(frame.flushOwned)
  openAuction, waitingForOwned = nil, false
  if sessionMarket and v and not v.close then
    v.close = time()
    emit("ah", v, true)
    auctionScan.close(v.close)
  end
end

-- Auctionator shares a price between houses. Keep its existing last-house check.
-- A compatible API must confirm the house itself, even when both houses have the same price.
local function collectPrices()
  local prices = Auctionator and Auctionator.API and Auctionator.API.v1
  if not (prices and prices.GetAuctionPriceByItemID) then return nil, "Auctionator not loaded" end
  local genuine = frame.auctionatorLoaded()
  local wanted = {}
  for _, pair in ipairs((countBags((containerLists())))) do wanted[pair[1]] = true end
  for _, prof in pairs(chardb.recipes or {}) do
    for _, r in ipairs(prof.recipes or {}) do
      if r.item then wanted[r.item] = true end
      for _, m in ipairs(r.mats or {}) do wanted[m[1]] = true end
    end
  end
  local market = sessionMarket or "saved"
  chardb.ahMarket = nil -- written by 0.2.0; it outlived the session that set it
  chardb.priceSeen = chardb.priceSeen or {}
  local seen = chardb.priceSeen
  seen.faction, seen.neutral = seen.faction or {}, seen.neutral or {}
  local mine, other = seen[market] or {}, seen[market == "neutral" and "faction" or "neutral"]
  local out = {}
  for id in pairs(wanted) do
    local price = frame.housePrice(prices, genuine, id, sessionMarket)
    local age, elsewhere
    if (genuine or price) and prices.GetAuctionAgeByItemID then
      age = frame.number((api(prices.GetAuctionAgeByItemID, ADDON_NAME, id)))
    end
    if price then
      if market == "saved" then -- not attributable to either house
      elseif genuine and other[id] == price and mine[id] ~= price then price, age, elsewhere = nil, nil, true
      else mine[id] = price end
    end
    -- Forever exposes item info under C_Item; the old global is gone on this client.
    local name, _, _, _, _, _, _, _, _, _, vendor, _, _, bind = ItemInfo(id)
    if price or vendor or name then out[#out + 1] = { id = id, name = name, min = price, ageDays = age, vendor = vendor, bind = bind, otherHouse = elsewhere } end
  end
  table.sort(out, function(a, b) return a.id < b.id end)
  return { source = genuine and "Auctionator" or "Compatible API", market = market, prices = out }
end

local function readSpellName(id)
  local name = api(GetSpellInfo, id)
  if name then return name end
  local info = api(C_Spell and C_Spell.GetSpellInfo, id)
  return type(info) == "table" and info.name or nil
end

-- The player's own key bindings, so an AI can say which keys are free. Only bound commands,
-- as {key, command} rows. Headers and empty rows are skipped; size is capped.
local function collectBindings()
  if not (has("GetNumBindings") and has("GetBinding")) then return nil end
  local rows, mark = {}, frame.unread
  for i = 1, math.min(frame.number(frame.fetch("GetNumBindings")) or 0, 1000) do
    -- GetBinding returns command, category, key1, key2, ... and category can be nil.
    local function read(...) return select("#", ...), {...} end
    local count, values = read(pcall(GetBinding, i))
    local command = values[1] and values[2]
    if not values[1] or issecretvalue and issecretvalue(command) then frame.unread = frame.unread + 1 end
    if isPlainString(command) and #command <= 80 and not command:match("^HEADER_") then
      for j = 4, math.min(count, 7) do
        local key = values[j]
        if isPlainString(key) and #key > 0 and #key <= 40 then rows[#rows + 1] = {key, command} end
        if #rows >= 300 then return rows end
      end
    end
  end
  return frame.listed(rows, mark)
end

local function collectActionbars()
  if not has("GetActionInfo") then return nil, "no action slot API" end
  local slots, other, mark = {}, {}, frame.unread
  -- Bars 6 to 8 are slots 145 to 180. The slots between belong to vehicles and other temporary bars.
  for i = 1, 180 do
    local kind, id
    if i <= 120 or i > 144 then kind, id = api(GetActionInfo, i) end
    if type(id) == "number" and (kind == "spell" or kind == "item" or kind == "macro") then
      local name
      if kind == "spell" then name = readSpellName(id)
      elseif kind == "item" then name = api((C_Item and C_Item.GetItemInfo) or GetItemInfo, id)
      end
      slots[#slots + 1] = { slot = i, type = kind, id = id, name = name }
    elseif isPlainString(kind) and #kind <= 32 then
      -- A gear set is identified by the player's own text, so only its type is kept.
      other[#other + 1] = { slot = i, type = kind, id = frame.number(id) }
    end
  end
  if not (other[1] or frame.listed(slots, mark)) then return nil, "unsure" end
  local forms, stances = frame.number((api(GetNumShapeshiftForms))), nil
  if forms then
    stances = {}
    for i = 1, math.min(forms, 10) do
      local id = frame.number((select(4, api(GetShapeshiftFormInfo, i))))
      stances[i] = { button = i, spell = id, name = id and readSpellName(id) or nil }
    end
  end
  return { slots = slots, bindings = collectBindings(), other = other, stances = stances }
end

local MACRO_LINES = { cast = true, castsequence = true, castrandom = true, use = true, userandom = true,
  showtooltip = true, show = true, petattack = true, petfollow = true, stopcasting = true, startattack = true }
local function macroBody(body, aliases)
  local lines = {}
  for line in body:gmatch("[^\r\n]+") do
    local head, rest = line:match("^%s*([/#][^%s]+)%s*(.*)$")
    local command = head and (aliases[head:lower()] or head:sub(2):lower())
    if command and MACRO_LINES[command] then
      -- Keep cast/use clauses and common unit tokens. Chat, scripts and named target commands stay local.
      if command == "petattack" or command == "petfollow" or command == "startattack" or command == "stopcasting" then
        line = "/" .. command
      else
        line = head:sub(1, 1) .. command .. (rest == "" and "" or " " .. rest)
        local function selector(prefix, unit)
          if unit:match("^party%d+$") or unit:match("^raid%d+$") or unit == "player" or unit == "pet" or unit == "focus"
            or unit == "mouseover" or unit == "target" or unit == "targettarget" or unit == "cursor" then return prefix .. unit end
          return prefix .. "redacted"
        end
        line = line:gsub("(@)([^,%]%s]+)", selector):gsub("(target=)([^,%]%s]+)", selector)
        line = line:gsub("Player%-%d+%-%x+", "[redacted]"):gsub("Pet%-([%w%-]+)", "[redacted]")
      end
      lines[#lines + 1] = line
    end
  end
  return table.concat(lines, "\n")
end

local function collectMacros()
  if not (has("GetNumMacros") and has("GetMacroInfo")) then return nil, "no macro API" end
  local account, character = api(GetNumMacros)
  if type(account) ~= "number" or type(character) ~= "number" then return nil, "macro counts unavailable" end
  local items, aliases, mark = {}, {}, frame.unread
  for command in pairs(MACRO_LINES) do
    for i = 1, 12 do
      local alias = _G["SLASH_" .. command:upper() .. i]
      if type(alias) == "string" then aliases[alias:lower()] = command end
    end
  end
  for _, group in ipairs({ {0, account, "account"}, {MAX_ACCOUNT_MACROS or 120, character, "character"} }) do
    for i = group[1] + 1, group[1] + math.min(group[2], 200) do
      local name, icon, body = api(GetMacroInfo, i)
      if type(name) == "string" and type(body) == "string" then
        local spells, unresolved = {}, 0
        for line in macroBody(body, aliases):gmatch("[^\n]+") do
          local command, rest = line:match("^/(%a+) (.+)$")
          if command == "cast" or command == "castrandom" or command == "castsequence" then
            for token in rest:gsub("%b[]", ""):gsub("reset=%S+%s*", ""):gmatch("[^,;]+") do
              local label = token:match("^%s*!?(.-)%s*$")
              local stem, rank = label:match("^(.-)%s*%([^%d]*(%d+)%)$")
              local lookup = stem or label
              local info = api(C_Spell and C_Spell.GetSpellInfo, lookup)
              local id = tonumber(lookup:match("spell:(%d+)")) or (type(info) == "table" and info.spellID)
                or select(7, api(GetSpellInfo, lookup))
              if type(id) == "number" and id > 0 then spells[#spells + 1] = { id = id, rank = tonumber(rank) }
              elseif label ~= "" and label ~= "null" then unresolved = unresolved + 1 end
            end
          end
        end
        items[#items + 1] = { id = i, scope = group[3], icon = type(icon) == "number" and icon or nil,
          spells = spells, unresolved = unresolved }
      end
    end
  end
  if not frame.listed(items, mark) then return nil, "unsure" end
  return { items = items }
end

local function addKnownFlyout(spells, flyout)
  local _, _, count, known = api(GetFlyoutInfo, flyout)
  if not known or type(count) ~= "number" then return end
  for i = 1, math.min(count, 100) do
    local id, _, learned, name = api(GetFlyoutSlotInfo, flyout, i)
    if learned and type(id) == "number" and id > 0 then
      spells[#spells + 1] = { id = id, name = name or readSpellName(id) }
    end
  end
end

local function collectSpellbook()
  local book = C_SpellBook or {}
  local modern = has("C_SpellBook.GetNumSpellBookSkillLines") and has("C_SpellBook.GetSpellBookSkillLineInfo")
    and has("C_SpellBook.GetSpellBookItemInfo")
  local bank = Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Player or 0
  local spellType = Enum and Enum.SpellBookItemType and Enum.SpellBookItemType.Spell
  local flyoutType = Enum and Enum.SpellBookItemType and Enum.SpellBookItemType.Flyout
  local count = api(modern and book.GetNumSpellBookSkillLines or GetNumSpellTabs)
  if type(count) ~= "number" then return nil, "no player spellbook API" end
  local tabs, mark = {}, frame.unread
  local future = Enum and Enum.SpellBookItemType and Enum.SpellBookItemType.FutureSpell
  local passive, later, low, lowByName = nil, modern and future and has("C_SpellBook.GetSpellBookItemLevelLearned") and {} or nil,
    modern and has("C_SpellBook.IsSpellBookItemLowRank") and {} or nil, {}
  for tab = 1, math.min(count, 32) do
    local name, offset, size
    if modern then
      local row = api(book.GetSpellBookSkillLineInfo, tab)
      if row and (not row.offSpecID or row.offSpecID == 0) then name, offset, size = row.name, row.itemIndexOffset, row.numSpellBookItems end
    else
      local label, _, first, length = api(GetSpellTabInfo, tab)
      name, offset, size = label, first, length
    end
    if type(name) == "string" and type(offset) == "number" and type(size) == "number" then
      local spells, byName = {}, {}
      for slot = offset + 1, offset + math.min(size, 750) do
        local id, label, subtext
        if modern then
          local row = shown(api(book.GetSpellBookItemInfo, slot, bank))
          if row and flyoutType and row.itemType == flyoutType and not row.isOffSpec then
            addKnownFlyout(spells, row.actionID)
          elseif row and later and row.itemType == future then
            local spell, level = frame.number(row.spellID or row.actionID), frame.number((api(book.GetSpellBookItemLevelLearned, slot, bank)))
            if spell and level and level > 0 and not row.isOffSpec then
              later[#later + 1] = { id = spell, name = boundedText(row.name, 64), level = level,
                rank = isPlainString(row.subName) and tonumber(row.subName:match("%d+")) or nil }
            end
          elseif row and low and row.itemType == spellType and not row.isOffSpec and isPlainString(row.name)
            and api(book.IsSpellBookItemLowRank, slot, bank) then
            local spell, rank = frame.number(row.spellID or row.actionID), isPlainString(row.subName) and tonumber(row.subName:match("%d+")) or nil
            local entry = lowByName[row.name]
            if spell and not entry then entry = { name = row.name, ranks = {} }; lowByName[row.name], low[#low + 1] = entry, entry end
            if spell then entry.ranks[#entry.ranks + 1] = { id = spell, rank = rank } end
          elseif row and (not spellType or not row.itemType or row.itemType == spellType) and not row.isFutureSpell and not row.isOffSpec
            and not api(book.IsSpellBookItemLowRank, slot, bank) then
            id, label, subtext = row.spellID or row.actionID, row.name, row.subName
            if type(row.isPassive) == "boolean" then
              passive = passive or {}
              if row.isPassive and frame.number(id) then passive[#passive + 1] = id end
            end
            subtext = subtext or api((C_Spell and C_Spell.GetSpellSubtext) or GetSpellSubtext, id)
          end
        else
          local kind, spell = api(GetSpellBookItemInfo, slot, BOOKTYPE_SPELL or "spell")
          if kind == "FLYOUT" then
            addKnownFlyout(spells, spell)
          elseif not kind or kind == "SPELL" then
            local fallback
            label, subtext, fallback = api(GetSpellBookItemName, slot, BOOKTYPE_SPELL or "spell")
            id = spell or fallback
          end
        end
        if type(id) == "number" and id > 0 then
          label = label or readSpellName(id)
          local rank = type(subtext) == "string" and tonumber(subtext:match("%d+")) or nil
          local key = label or id
          local index = byName[key] or (#spells + 1)
          local old = spells[index]
          if not old or (rank or 0) >= (old.rank or 0) then
            spells[index] = { id = id, name = label, rank = rank }
            byName[key] = index
          end
        end
      end
      tabs[#tabs + 1] = { name = name, spells = spells }
    end
  end
  -- Without one readable spell this is not an empty book. Keep the last good one.
  local some = false
  for _, tab in ipairs(tabs) do some = some or tab.spells[1] ~= nil end
  if not some and frame.unread ~= mark then return nil, "unsure" end
  later, low = later and frame.listed(later, mark), low and frame.listed(low, mark)
  if low then
    -- A shorter record: the rank and ID of each lower rank under one spell name.
    for _, entry in ipairs(low) do
      for i, row in ipairs(entry.ranks) do entry.ranks[i] = { row.id, row.rank } end
    end
  end
  -- The lowest levels come first, so a long list ends with the spells furthest away.
  local total
  if later then
    table.sort(later, function(a, b) return a.level < b.level or a.level == b.level and a.id < b.id end)
    if #later > 120 then total = #later end
    for i = #later, 121, -1 do later[i] = nil end
  end
  return { tabs = tabs, passive = passive, future = later, futureTotal = total, lowRanks = low }
end

-- These IDs describe use effects, not training recipes or NPC portals. Only owned items and learned spells qualify.
local TRAVEL_ITEMS = {
  [6948] = { name = "Hearthstone", bind = true },
  [17191] = { name = "Scepter of Celebras", destination = "Earth Song Falls, Maraudon", useIn = "Maraudon portal pedestal" },
  [18984] = { name = "Dimensional Ripper - Everlook", destination = "Everlook", equip = "trinket" },
  [18986] = { name = "Ultrasafe Transporter: Gadgetzan", destination = "Gadgetzan", equip = "trinket" },
  [21711] = { name = "Lunar Festival Invitation", destination = "Moonglade", useIn = "Greater Moonlight during Lunar Festival" },
  [30542] = { name = "Dimensional Ripper - Area 52", destination = "Area 52", equip = "trinket" },
  [30544] = { name = "Ultrasafe Transporter: Toshley's Station", destination = "Toshley's Station", equip = "trinket" },
  [243229] = { name = "Hearthstone of the Dawn", destination = "Light's Hope Chapel" },
  [260819] = { name = "EZ-Thro Field Transporter: Gadgetzan", destination = "Gadgetzan", equip = "trinket" },
  [260820] = { name = "SAF-T Emergency Ripper: Everlook", destination = "Everlook", equip = "trinket" },
  [260821] = { name = "EZ and SAF Field Transporter: Mt. Hyjal", destination = "Kaylaena's Workshop, Mount Hyjal", equip = "trinket" },
  [260823] = { name = "Dimensional Transporter - Mt. Hyjal", destination = "Kaylaena's Workshop, Mount Hyjal" },
  [260830] = { name = "SAF-T Teleport", destination = "20 yards forward" },
  [282006] = { name = "Crumbling Hearthstone", destination = "Stormwind" },
  [284163] = { name = "Scarlet Hearthstone", bind = true }, -- the usable bag item
}
for _, id in ipairs({22589, 22630, 22631, 22632}) do
  TRAVEL_ITEMS[id] = { name = "Atiesh, Greatstaff of the Guardian", destination = "Karazhan", equip = "weapon" }
end
for rank, id in ipairs({17691, 17900, 17901, 17902, 17903, 17904}) do
  TRAVEL_ITEMS[id] = { name = "Stormpike Insignia Rank " .. rank, destination = "Dun Baldar",
    equip = "trinket", useIn = "Alterac Valley" }
end
for rank, id in ipairs({17690, 17905, 17906, 17907, 17908, 17909}) do
  TRAVEL_ITEMS[id] = { name = "Frostwolf Insignia Rank " .. rank, destination = "Frostwolf Keep",
    equip = "trinket", useIn = "Alterac Valley" }
end

local TRAVEL_SPELLS = {
  [556] = { name = "Astral Recall", bind = true },
  [1953] = { name = "Blink", destination = "Up to 20 yards forward" },
  [18960] = { name = "Teleport: Moonglade", destination = "Moonglade" },
  [1297659] = { name = "Teleport: Dalaran", destination = "Dalaran", reagent = 17031 },
}
for _, city in ipairs({
  {"Stormwind", 3561, 10059}, {"Ironforge", 3562, 11416}, {"Darnassus", 3565, 11419},
  {"Orgrimmar", 3567, 11417}, {"Undercity", 3563, 11418}, {"Thunder Bluff", 3566, 11420},
}) do
  local destination, teleport, portal = unpack(city)
  TRAVEL_SPELLS[teleport] = { name = "Teleport: " .. destination, destination = destination, reagent = 17031 }
  TRAVEL_SPELLS[portal] = { name = "Portal: " .. destination, destination = destination, reagent = 17032 }
end

-- Reuse the regular ownership captures. Cooldown events only read cooldowns for matching IDs.
local travelInputs = { bags = false, equip = false, spellbook = false }
local function spellCooldown(id, clock, craft)
  local info = api(C_Spell and C_Spell.GetSpellCooldown, id)
  if type(info) == "table" then
    if craft and api(issecretvalue, info.isOnGCD) then return end
    if craft and info.isOnGCD then return nil, "gcd" end
    return cooldownRemaining(info.startTime, info.duration, info.isEnabled, clock, craft)
  end
  if craft then return end
  local start, duration, enabled = api(GetSpellCooldown, id)
  return cooldownRemaining(start, duration, enabled, clock)
end

-- Only spell IDs and the opaque counter identity persist, never timer readings.
do
  local lines = {[18560] = 197}
  for _, id in ipairs({11479,11480,17187,17559,17560,17561,17562,17563,17564,17565,17566,22430,25146,1317279}) do lines[id] = 171 end
  -- Fishing, Herbalism, Skinning and Lockpicking have no recipe window.
  local noWindow = {[356]=true, [182]=true, [393]=true, [633]=true}
  local jobs, watch, owners = {}, {}, {}
  local previous, published, tools, cleared

  local function nextSequence()
    local id, n = chardb.installationId, chardb.craftSequence
    if type(id) ~= "string" or #id ~= 24 or not id:match("^[0-9a-f]+$") or
        type(n) ~= "number" or n < 0 or n % 1 ~= 0 or n >= 2147483647 then
      -- No character, account, machine or clock inputs. Rotate before signed integer overflow.
      local parts = {}
      for i = 1, 6 do parts[i] = string.format("%04x", math.random(0, 65535)) end
      chardb.installationId, chardb.craftSequence = table.concat(parts), 0
      chardb.craftPublished = {}
      for _, p in pairs(owners) do p.rows = nil end
      previous, tools, cleared = nil, nil, nil
    end
    chardb.craftPublished = chardb.craftPublished or {}
    return chardb.craftSequence + 1
  end

  function crafting.skills(data)
    if not GetProfessions or not GetProfessionInfo then return end
    -- Slots can load one at a time. Validate the whole read before changing
    -- any owner or interpreting an absent profession as an unlearn.
    local roster = {}
    for _, s in ipairs(data and data.skills or {}) do
      if s.kind == "profession" then
        if not s.name or s.name == "" or not s.rank or s.rank <= 0 or not s.skillLine or s.skillLine <= 0 then return end
        roster[s.skillLine] = s
      end
    end
    if not next(roster) then return end
    if not crafting.synced then
      for line in pairs(chardb.craftPublished or {}) do if not roster[line] then return end end
    end
    local active, changed = {}, false
    chardb.craftSpells = chardb.craftSpells or {}
    for line, s in pairs(roster) do
      if not noWindow[line] then
        local owner = owners[line]
        if not owner or s.rank < owner.rank then
          owner, changed = {name = s.name, line = line, recipes = {},
            known = not owner and chardb.craftSpells[line] or {}}, true
        end
        owner.rank, active[line] = s.rank, owner
      end
    end
    for line, old in pairs(owners) do
      if active[line] ~= old then
        -- A verified replacement or rank reset supersedes the old roster.
        -- Cover it with an empty list in the next successful publication.
        if chardb.craftPublished and chardb.craftPublished[line] then
          cleared = cleared or {}
          cleared[boundedText(old.name, 64)] = line
          chardb.craftPublished[line] = nil
        end
        chardb.craftSpells[line] = nil
        for key in pairs(old.recipes) do watch[key] = nil end
        old.recipes, changed = {}, true
      end
    end
    owners, crafting.ready = active, true
    if not next(owners) then crafting.window, crafting.opening, crafting.unreadable = nil, nil, nil end
    return changed
  end

  -- Only a readable owner window establishes membership in this session.
  function crafting.roster(data, listed, readable)
    local owner = owners[data.skillLine]
    if not owner then return end
    owner.discovered = nil
    if not readable then return end
    local current = {}
    for _, row in ipairs(data.recipes) do
      current[row.id] = owner.recipes[row.id] or {owner = owner, id = row.id, name = row.name}
    end
    for id in pairs(owner.known) do if not listed[id] then return end end
    for id in pairs(owner.recipes) do if not listed[id] then return end end
    owner.unresolved = nil
    for id, line in pairs(lines) do
      if line == owner.line and not listed[id] then
        local info = api(C_TradeSkillUI.GetRecipeInfo, id)
        if info and info.learned then return end
        if line == 171 and id > 11480 and (not info or info.learned ~= false) then owner.unresolved = true end
      end
    end
    for key in pairs(owner.recipes) do if not current[key] then watch[key] = nil end end
    owner.incomplete = nil
    for key, r in pairs(current) do
      if lines[r.id] or owner.known[key] then watch[key] = r
      elseif not owner.recipes[key] or (crafting.opening and r.failed) then
        r.failed = nil
        jobs[#jobs + 1] = r
      elseif r.failed then owner.incomplete = true
      end
    end
    owner.recipes, owner.discovered = current, true
    crafting.window, crafting.opening, crafting.unreadable = owner, nil, nil
  end

  local function shared(id) return lines[id] == 171 and id > 11480 end
  local function affected(a, b) return a == b or (shared(a) and shared(b)) end

  function crafting.used(id)
    if not id or api(InCombatLockdown) then return end
    for _, owner in pairs(owners) do
      local r = owner.recipes[id]
      if r or (not owner.rows and owner.known[id]) then
        if r then
          r.cast = true
          if not watch[id] then r.first, watch[id] = true, r end
        end
        -- Close or logout can precede the callback. Try one bounded read for
        -- a published clock, then fall back to invalidation without API reads.
        local seen = not owner.rows and owner.known[id]
        for _, row in ipairs(owner.rows or {}) do
          if affected(row.spell, id) then seen = true; break end
        end
        if seen then
          local trigger = r or {id = id, owner = owner}
          if not api(crafting.collect, true, trigger) then crafting.collect(true, trigger, true) end
        end
        return true
      end
    end
  end

  local function read(r, ui, clock)
    local trade, charged = crafting.trade(ui.GetRecipeCooldown, r.id)
    if trade then r.trade, r.charged = true, charged end
    -- A generic recharge clock cannot tell us whether a usable charge remains.
    if r.charged or (trade and trade > 0) then return trade end
    local seconds, reason = spellCooldown(r.id, clock, true)
    if seconds and seconds > 0 then return seconds end
    if trade then return trade end
    -- Generic spell zero can classify an ordinary recipe during discovery.
    -- It cannot establish a zero for a watched profession clock.
    if not r.trade and (not watch[r.id] or r.first) then return seconds, reason end
  end

  local function discover(ui)
    for _ = 1, 40 do
      local r = table.remove(jobs)
      if not r then break end
      local p = r.owner
      if p.recipes[r.id] == r then
        local seconds, reason
        if p == crafting.window then seconds, reason = read(r, ui, api(GetTime)) end
        if seconds == nil and reason ~= "gcd" then
          -- Retry this recipe on reopen without blocking independent clocks.
          r.failed, p.incomplete = true, true
        elseif r.trade or (seconds and seconds > 0) then
          watch[r.id] = r
        end
      end
    end
    return #jobs > 0
  end

  local function readTools(flushing, clock)
    if not travelInputs.bags then return end
    local rows = {}
    for _, id in ipairs({15846, 17716}) do
      local count = 0
      if crafting.dirtyBags then
        if not flushing then return end
        count = api(C_Item and C_Item.GetItemCount or GetItemCount, id, false)
        if type(count) ~= "number" then return end
      else
        for _, stack in ipairs(travelInputs.bags.items) do if stack[1] == id then count = stack[2] end end
      end
      if count > 0 then
        crafting.active = true
        local seconds = itemCooldown(id, clock, nil, true)
        if not seconds then return end
        rows[#rows + 1] = {item = id, remainingSeconds = seconds}
      end
    end
    return rows
  end

  function crafting.collect(flushing, trigger, invalidate)
    local ui, owner = C_TradeSkillUI, crafting.window
    if trigger and (invalidate or trigger.owner ~= owner or #jobs > 0 or #(trigger.owner.rows or {}) > 40) then ui = nil end
    if not crafting.ready or crafting.unreadable or crafting.opening or (ui and crafting.foreignWindow()) then ui = nil end
    if flushing and #jobs > 0 and not trigger then return end
    if ui and #jobs > 0 and discover(ui) then return true end
    if next(watch) then crafting.active = true end
    local clock, rows, coverage, origins = api(GetTime), {}, {}, {}
    local sequence = nextSequence()
    local budget = flushing and 40 or 128
    -- Off-window calls can return a plausible zero. Read only the verified owner window.
    local base = ui and owner and api(ui.GetBaseProfessionInfo)
    local candidate, replaced
    if base and owners[base.professionID] == owner and owner.discovered then
      local batch, known, missing, cast, unresolved, active = {}, {}, owner.incomplete, false, owner.unresolved
      for key, r in pairs(watch) do
        if r.owner == owner then
          if budget == 0 then
            if not trigger then return end
            replaced = false
            break
          end
          budget = budget - 1
          local seconds = read(r, ui, clock)
          if trigger and affected(trigger.id, key) and seconds and (seconds > 0 or r.charged) then replaced = true end
          if r.cast and seconds == 0 and not r.charged and not r.first then seconds = nil end
          cast = cast or r.cast
          if r.first and seconds == 0 and not r.trade then watch[key] = nil
          else
            known[key] = true
            if seconds then
              r.first = nil
              if shared(key) and seconds > 0 then active = true end
              batch[#batch + 1] = {spell = r.id, name = boundedText(r.name, 120),
                profession = boundedText(owner.name, 64), remainingSeconds = seconds}
            else
              missing = true
              if shared(key) then unresolved = true end
            end
          end
        end
      end
      -- A missing member cannot prove a shared zero or veto a readable positive.
      if unresolved and not active then
        for i = #batch, 1, -1 do
          if shared(batch[i].spell) and batch[i].remainingSeconds == 0 then table.remove(batch, i); missing = true end
        end
      end
      -- A partial re-read of unchanged clocks adds no evidence. Keep their
      -- original sequence when the only new observation is a tool refresh.
      local observed = not missing or cast
      if not observed then
        local prior = {}
        for _, row in ipairs(owner.rows or {}) do prior[row.spell] = row.remainingSeconds end
        local elapsed = math.floor(clock or 0) - math.floor(owner.clock or 0)
        for _, row in ipairs(batch) do
          local expected = row.remainingSeconds > 0 and row.remainingSeconds + elapsed or 0
          if prior[row.spell] ~= expected or elapsed >= 900 then observed = true; break end
        end
      end
      if observed then candidate = {rows = batch, sequence = sequence, known = known, clock = clock} end
    end
    if trigger and not replaced then
      -- Drop the affected category only. The other rows retain their original receipt.
      owner = trigger.owner
      candidate = {rows = {}, sequence = sequence, carried = owner.carried or owner.sequence or "unknown", clock = owner.clock}
      for _, row in ipairs(owner.rows or {}) do
        if not affected(row.spell, trigger.id) then candidate.rows[#candidate.rows + 1] = row end
      end
    end
    -- Stage changes until all parts have been written. A suppressed or failed
    -- write must never lend its sequence to the next profession or bag refresh.
    local items = not (trigger and not replaced) and readTools(flushing, clock)
    local noTools = items and #items == 0 and (not tools or #tools.rows == 0)
    local reload = not previous and crafting.ready and next(chardb.craftPublished)
    if not candidate and not reload and not cleared and (not items or (noTools and (next(owners) or not ui))) then return end
    for name, line in pairs(cleared or {}) do coverage[name] = {sequence, line} end
    -- A bag upload can precede discovery. Use only the saved window's label
    -- to repeat the missing sequence, never its recipes as ownership evidence.
    for line, saved in pairs(chardb.craftPublished) do
      if not owners[line] then
        for name, prof in pairs(chardb.recipes or {}) do
          if prof.skillLine == line then
            coverage[boundedText(name, 64)] = {saved, line, "unknown"}
            break
          end
        end
      end
    end
    local bag = items and {rows = items, sequence = sequence, clock = clock} or tools
    if bag then
      coverage["@tools"], origins["@tools"] = {bag.sequence}, bag.clock
      for _, row in ipairs(bag.rows) do rows[#rows + 1] = row end
    end
    for _, p in pairs(owners) do
      local name = boundedText(p.name, 64)
      local batch = p == owner and candidate or p
      local saved = chardb.craftPublished[p.line]
      if batch.rows then
        coverage[name], origins[name] = {batch.sequence, p.line, batch.carried}, batch.clock
        for _, row in ipairs(batch.rows) do rows[#rows + 1] = row end
      elseif saved then
        -- The helper keeps only one carrier. A server that missed this sequence
        -- must discard older estimates, while one that received it keeps its date.
        coverage[name] = {saved, p.line, "unknown"}
      end
    end
    if #rows > 128 then return end
    crafting.active = #rows > 0 or next(watch) ~= nil
    table.sort(rows, function(a, b)
      return (a.item or a.spell) < (b.item or b.spell)
    end)
    -- Use the session clock only for local write coalescing. Neither clock
    -- nor absolute expiry travels in the cooldown payload.
    local signature = {}
    for name, scope in pairs(coverage) do signature[name] = scope[3] or true end
    for i, row in ipairs(rows) do
      local origin = origins[row.profession or "@tools"] or clock
      signature[i] = {row.spell or row.item, row.remainingSeconds > 0 and math.floor(origin or 0) + row.remainingSeconds or 0}
    end
    local body = json(signature)
    if not trigger and previous == body and clock and published and clock - published < 900 then return end
    -- Equal FLK1 headers let released helpers follow log order across counter resets.
    if not supplement("craftCooldowns", {complete = true, installationId = chardb.installationId,
      sequence = sequence, coverage = coverage, rows = rows}, 1, {"clog"}) then return end
    if candidate then
      owner.rows, owner.sequence, owner.clock, owner.carried = candidate.rows, sequence, candidate.clock, candidate.carried
      chardb.craftPublished[owner.line] = sequence
      if candidate.known then
        -- Missing clocks remain guarded against delayed zeros.
        for _, row in ipairs(candidate.rows) do watch[row.spell].cast = nil end
        owner.known, chardb.craftSpells[owner.line] = candidate.known, candidate.known
      end
    end
    chardb.craftSequence, tools, previous, published, cleared = sequence, bag, body, clock, nil
    if trigger then return true end
  end
end

local function travelReady(remaining, requirementMet)
  if requirementMet == false or (remaining and remaining > 0) then return false end
  if requirementMet and remaining == 0 then return true end
end

-- Taxi APIs are valid only while the player has the map open. Remember discoveries
-- across maps in the per-character save, never treating a map slot as a node ID.
local function recordFlights()
  local nodes, byID, byName = {}, {}, {}
  local function remember(name, id)
    name, id = boundedText(name, 120), itemNumber(id, 0, math.huge)
    if not name then return end
    local row = (id and byID[id]) or byName[name]
    if not row or (id and row.id and row.id ~= id) then
      row = {}
      nodes[#nodes + 1] = row
    end
    row.name, byName[name] = name, row
    if id then row.id, byID[id] = id, row end
    return true
  end
  for _, node in ipairs(chardb.flights and chardb.flights.nodes or {}) do remember(node.name, node.id) end
  local found = false
  local states = Enum and Enum.FlightPathState or { Current = 0, Reachable = 1 }
  local map = api(GetTaxiMapID)
  local data = api(C_TaxiMap and C_TaxiMap.GetAllTaxiNodes, map)
  for _, node in ipairs(type(data) == "table" and data or {}) do
    if not node.isMapLayerTransition and (node.state == states.Current or node.state == states.Reachable) then
      found = remember(node.name, node.nodeID) or found
    end
  end
  if not found then
    for i = 1, api(NumTaxiNodes) or 0 do
      local state = api(TaxiNodeGetType, i)
      if state == "CURRENT" or state == "REACHABLE" then
        found = remember(api(TaxiNodeName, i), api(TaxiNodeID, i)) or found
      end
    end
  end
  if not found then return end
  chardb.flights = { at = time(), nodes = nodes }
  return true
end

local function collectTravel()
  local bags, equip, book = travelInputs.bags, travelInputs.equip, travelInputs.spellbook
  if not (bags or equip or book or chardb.flights) then return nil, "no travel ownership capture" end
  local counts, equipped, owned, learned = {}, {}, {}, {}
  for _, row in ipairs(bags and bags.items or {}) do
    counts[row[1]] = row[2]
    if TRAVEL_ITEMS[row[1]] then owned[row[1]] = true end
  end
  for _, row in ipairs(equip and equip.items or {}) do
    if TRAVEL_ITEMS[row[2]] then equipped[row[2]], owned[row[2]] = row[1], true end
  end
  for _, tab in ipairs(book and book.tabs or {}) do
    for _, spell in ipairs(tab.spells) do
      if TRAVEL_SPELLS[spell.id] then learned[spell.id] = spell end
    end
  end

  local options = {}
  if not (bags and equip and book) and not next(owned) and not next(learned) then
    -- One of the three lists is unread, so "nothing to travel with" is not known.
    if not chardb.flights then return nil, "unsure" end
    options = nil
  end
  local clock, bind = api(GetTime), api(GetBindLocation)
  for id in pairs(owned) do
    local def, slot = TRAVEL_ITEMS[id], equipped[id]
    local name = api(ItemInfo, id)
    local row = { kind = "item", id = id, name = type(name) == "string" and name or def.name,
      destination = def.bind and bind or def.destination, useIn = def.useIn, remainingSeconds = itemCooldown(id, clock, slot) }
    if def.equip and equip then
      row.equipped = slot ~= nil
      if not slot and def.equip == "trinket" then row.equipCooldownSeconds = 30 end
    end
    row.ready = travelReady(row.remainingSeconds, not def.equip or row.equipped)
    options[#options + 1] = row
  end
  for id, spell in pairs(learned) do
    local def = TRAVEL_SPELLS[id]
    local row = { kind = "spell", id = id, name = spell.name or def.name,
      destination = def.bind and bind or def.destination, remainingSeconds = spellCooldown(id, clock), reagentId = def.reagent }
    if def.reagent and bags then row.reagentCount = counts[def.reagent] or 0 end
    row.ready = travelReady(row.remainingSeconds, not def.reagent or (row.reagentCount and row.reagentCount > 0))
    options[#options + 1] = row
  end
  if options then table.sort(options, function(a, b)
    if a.kind ~= b.kind then return a.kind < b.kind end
    return a.id < b.id
  end) end
  return { options = options, flights = chardb.flights }
end

-- Pet book and pet bar entries pack the action state into the high byte of the id (0x07 command,
-- 0x06 stance, 0x01 passive, 0x81/0xC1 spell); the low 24 bits are the spell ID.
local function petAction(id)
  if type(id) ~= "number" or id <= 0 then return end
  if id < 0x1000000 then return id, nil end
  local state, low = math.floor(id / 0x1000000), id % 0x1000000
  if state == 0x07 or state == 0x06 or low == 0 then return nil, "command" end
  return low, state == 0x01
end

local function rankOf(subtext)
  return type(subtext) == "string" and tonumber(subtext:match("%d+")) or nil
end

local function isToken(name) return type(name) == "string" and name:find("^PET_") ~= nil end

local function petAbilities()
  local book = C_SpellBook or {}
  local bank = Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Pet
  local modern = bank ~= nil and has("C_SpellBook.HasPetSpells") and has("C_SpellBook.GetSpellBookItemInfo")
  if not modern and not (has("HasPetSpells") and has("GetSpellBookItemName")) then return nil end
  local out, mark = {}, frame.unread
  local open = frame.open
  local count = open(api(modern and book.HasPetSpells or HasPetSpells))
  if type(count) ~= "number" then return frame.listed(out, mark) end -- no value: this pet has no spells
  for i = 1, math.min(count, 64) do
    local id, name, subtext, passive
    if modern then
      local row = open(api(book.GetSpellBookItemInfo, i, bank))
      if type(row) == "table" then
        row = frame.readable({ spellID = row.spellID, actionID = row.actionID, name = row.name, subName = row.subName, isPassive = row.isPassive })
        local decoded, flag = petAction(row.actionID)
        id, name, subtext = row.spellID or decoded, row.name, row.subName
        if row.spellID == nil and flag == "command" then id = nil end
        passive = row.isPassive or flag == true or open(api(C_Spell and C_Spell.IsSpellPassive, id))
      end
    else
      local kind, raw = open(api(GetSpellBookItemInfo, i, BOOKTYPE_PET or "pet"))
      local fallback
      name, subtext, fallback = open(api(GetSpellBookItemName, i, BOOKTYPE_PET or "pet"))
      local decoded, flag = petAction(raw)
      id = (flag ~= "command") and (type(fallback) == "number" and fallback or decoded) or nil
      passive = flag == true or (kind ~= nil and open(api(IsPassiveSpell, i, BOOKTYPE_PET or "pet")))
    end
    if type(id) == "number" and id > 0 and not isToken(name) then
      subtext = subtext or open(api((C_Spell and C_Spell.GetSpellSubtext) or GetSpellSubtext, id))
      out[#out + 1] = { spell = id, name = name or open(readSpellName(id)), rank = rankOf(subtext), passive = passive and true or nil }
    end
  end
  return frame.listed(out, mark)
end

local function petBar()
  if not has("GetPetActionInfo") then return nil end
  local out, mark, open = {}, frame.unread, frame.open
  for slot = 1, math.min(tonumber(NUM_PET_ACTION_SLOTS) or 10, 12) do
    local raw = { api(GetPetActionInfo, slot) }
    local name, b, c, d, e, f, g = open(unpack(raw, 1, 7))
    -- A hidden name does not hide the rest of the slot.
    if name or type(raw[1]) ~= "nil" and type(g) == "number" then
      -- Older clients return a subtext before the texture; newer ones start the flags at the third value
      -- and add the spell ID.
      local subtext, token, allowed, enabled, spell
      local function flag(value, i) if value then return true elseif type(raw[i]) == "nil" or not (issecretvalue and issecretvalue(raw[i])) then return false end end
      local first = 6
      if type(c) == "string" or type(c) == "number" then
        subtext, token, allowed, enabled = b, d, f, g
      else
        token, allowed, enabled, spell, first = c, e, f, g, 5
      end
      local row = { slot = slot, autocastAllowed = flag(allowed, first), autocastEnabled = flag(enabled, first + 1) }
      if token or isToken(name) then
        row.command = name
      else
        row.name, row.spell, row.rank = name or open(readSpellName(spell)), type(spell) == "number" and spell or nil, rankOf(subtext)
      end
      out[#out + 1] = row
    end
  end
  return frame.listed(out, mark)
end

local function petTraitTalents()
  local T, kinds = C_Traits, Enum and Enum.TraitConfigType
  if not (T and T.GetConfigsByType and T.GetConfigInfo and T.GetTreeNodes and T.GetNodeInfo and type(kinds) == "table") then return end
  local kind
  for key, value in pairs(kinds) do if type(key) == "string" and key:lower():find("pet") then kind = value end end
  local configs = kind and T.GetConfigsByType(kind)
  local cid = type(configs) == "table" and configs[1]
  local ci = cid and T.GetConfigInfo(cid)
  if type(ci) ~= "table" or type(ci.treeIDs) ~= "table" or not ci.treeIDs[1] then return end
  local nodes, ys, xs = {}, {}, {}
  for _, nid in ipairs(T.GetTreeNodes(ci.treeIDs[1]) or {}) do
    local ni = T.GetNodeInfo(cid, nid)
    if type(ni) == "table" then
      local eid = (ni.activeEntry and ni.activeEntry.entryID) or (ni.entryIDs and ni.entryIDs[1])
      local e = eid and T.GetEntryInfo and T.GetEntryInfo(cid, eid)
      local def = type(e) == "table" and e.definitionID and T.GetDefinitionInfo and T.GetDefinitionInfo(e.definitionID)
      local spell = type(def) == "table" and def.spellID or nil
      local n = { name = type(def) == "table" and def.overrideName or (spell and readSpellName(spell)), spell = spell,
        rank = tonumber(ni.ranksPurchased) or 0, max = tonumber(ni.maxRanks) or 0, x = tonumber(ni.posX) or 0, y = tonumber(ni.posY) or 0 }
      nodes[#nodes + 1] = n
      ys[n.y], xs[n.x] = true, true
    end
  end
  local function order(set) local list = {} for v in pairs(set) do list[#list + 1] = v end table.sort(list)
    local at = {} for i, v in ipairs(list) do at[v] = i end return at end
  local rowOf, colOf = order(ys), order(xs)
  local list = {}
  for _, n in ipairs(nodes) do
    if n.rank > 0 then list[#list + 1] = { name = n.name, spell = n.spell, tier = rowOf[n.y], col = colOf[n.x], rank = n.rank, max = n.max } end
  end
  return list
end

-- Pet talents: Forever's API is unknown, so try the WotLK-style pet tree (isPet argument), then a pet trait config.
local function petTalents()
  local open = frame.open
  local unspent = open(api(GetPetTalentPoints)) or open(api(GetUnspentTalentPoints, false, true))
  if type(unspent) ~= "number" then unspent = nil end
  if GetNumTalentTabs and GetNumTalents and GetTalentInfo then
    local tabs = open(api(GetNumTalentTabs, false, true))
    if type(tabs) == "number" and tabs > 0 then
      -- A client that ignores the pet argument returns the player's own trees: compare the first talent.
      local petFirst = open(api(GetTalentInfo, 1, 1, false, true))
      local playerFirst = open(api(GetTalentInfo, 1, 1, false, false))
      if petFirst ~= nil and petFirst ~= playerFirst then
        local list, mark = {}, frame.unread
        for tab = 1, math.min(tabs, 3) do
          local a, b = open(api(GetTalentTabInfo, tab, false, true))
          local tree = type(a) == "string" and a or (type(b) == "string" and b or nil)
          for i = 1, math.min(open(api(GetNumTalents, tab, false, true)) or 0, 40) do
            local name, _, tier, col, rank, max = open(api(GetTalentInfo, tab, i, false, true))
            if name and (rank or 0) > 0 then list[#list + 1] = { name = name, tree = tree, tier = tier, col = col, rank = rank, max = max } end
          end
        end
        return { source = "GetTalentInfo", unspent = unspent, talents = frame.listed(list, mark) }
      end
    end
  end
  local ok, traits = pcall(petTraitTalents)
  if ok and traits then return { source = "C_Traits", unspent = unspent, talents = traits } end
  return { status = "unavailable", reason = "no pet talent API", unspent = unspent }
end

-- A warlock's pet book shows only the summoned demon's spells. Remember each demon's last
-- read so the ranks of demons not summoned now stay available.
local function demonList()
  local saved = chardb and chardb.demons
  if type(saved) ~= "table" then return nil end
  local out = {}
  for _, row in pairs(saved) do if type(row) == "table" then out[#out + 1] = row end end
  table.sort(out, function(a, b) return tostring(a.family) < tostring(b.family) end)
  return out
end

local function collectPet()
  local class = select(2, api(UnitClass, "player"))
  local warlock = class == "WARLOCK"
  if class ~= "HUNTER" and not warlock then return nil, "hunter or warlock only" end
  -- Each value is opened on its own: one that the game hides costs its own field, never the whole pet.
  local open = frame.open
  local found = api(UnitExists, "pet")
  local present = open(found)
  if present == nil and type(found) ~= "nil" then return nil, "unsure" end -- hidden: neither a pet nor none
  if not present or present == 0 then
    if present == nil and not has("UnitExists") then return nil, "no pet presence API" end
    -- Keep the last summoned pet's details so a dismissed pet can still be described.
    return { present = false, lastSeen = chardb and chardb.lastPet or nil, demons = warlock and demonList() or nil }
  end
  if not warlock then pcall(frame.withdrawPetCare) end
  local pet = C_PetInfo or {}
  local happiness, damagePercent, loyaltyRate = open(api(pet.GetPetHappiness or GetPetHappiness))
  local total, spent = open(api(pet.GetPetTrainingPoints or GetPetTrainingPoints))
  local loyalty = open(api(pet.GetPetLoyalty or GetPetLoyalty))
  if type(loyalty) ~= "string" and type(loyalty) ~= "number" then loyalty = nil end
  local function safe(fn) local ok, v = pcall(fn) if ok then return v end end
  local data = { present = true, name = (open(api(UnitName, "pet"))), family = (open(api(UnitCreatureFamily, "pet"))),
    level = (open(api(UnitLevel, "pet"))), healthMax = (open(api(UnitHealthMax, "pet"))), happiness = happiness,
    damagePercent = damagePercent, loyaltyRate = loyaltyRate, loyalty = loyalty,
    trainingPoints = type(total) == "number" and type(spent) == "number" and total - spent or nil,
    trainingPointsTotal = total, talentPoints = (open(api(GetPetTalentPoints))),
    abilities = safe(petAbilities), actionBar = safe(petBar), talents = safe(petTalents) }
  frame.readable(data)
  -- Older pet bars give no spell ID: take it from the pet book by name.
  for _, row in ipairs(data.actionBar or {}) do
    for _, ability in ipairs(data.abilities or {}) do
      if row.spell == nil and row.name ~= nil and ability.name == row.name then row.spell = ability.spell end
    end
  end
  if chardb then
    local seen = { seenAt = time() }
    for k, v in pairs(data) do if k ~= "present" then seen[k] = v end end
    chardb.lastPet = seen
    if warlock and isPlainString(data.family) and type(data.abilities) == "table" then
      chardb.demons = type(chardb.demons) == "table" and chardb.demons or {}
      local spells = {}
      for i, row in ipairs(data.abilities) do
        if i > 24 then break end
        spells[i] = { spell = row.spell, name = row.name, rank = row.rank, passive = row.passive }
      end
      chardb.demons[data.family] = { family = data.family, name = data.name, level = data.level, seenAt = seen.seenAt,
        abilities = spells }
    end
  end
  if warlock then data.demons = demonList() end
  return data
end

-- Battleground matches, own results only: map, queue wait, duration, win or loss, the player's own
-- score row, and what the match added to rank points, battleground reputation and marks. Other
-- players' rows are never read past finding the player's own name.
local HONOR_CURRENCY, PVP_RANK_FACTION = 1792, 2800
-- One table keeps the main chunk under Lua's 200-local limit.
local pvpLog = {}
do
local BG_MARKS = { 20558, 20559, 20560 }
local BG_FACTIONS = { 889, 890, 509, 510, 729, 730 }
function pvpLog.rankPoints()
  local d = api(C_MajorFactions and C_MajorFactions.GetMajorFactionData, PVP_RANK_FACTION)
  if type(d) ~= "table" then return nil end
  local earned = itemNumber(d.renownReputationEarned, -1, math.huge)
  local threshold = itemNumber(d.renownLevelThreshold, 0, math.huge)
  if not earned then return nil end
  return { earned = earned, threshold = threshold, level = itemNumber(d.renownLevel, -1, 1000) }
end
-- Spendable Honor. UnitHonor is progress to the next honor level, a different number.
function pvpLog.honor()
  local currency = api(C_CurrencyInfo and C_CurrencyInfo.GetCurrencyInfo, HONOR_CURRENCY)
  local honor, honorMax
  if type(currency) == "table" then
    honor = itemNumber(currency.quantity, -1, math.huge)
    honorMax = honor and itemNumber(currency.maxQuantity, 0, math.huge)
  end
  return honor or itemNumber((api(GetHonorCurrency)), -1, math.huge), honorMax
end
-- The rank panel's season limits and next reward. The end is a time rounded to the hour, so it stays the same between reads.
function pvpLog.season()
  local M, num = C_MajorFactions or {}, frame.number
  local info = api(M.GetMajorFactionProgressionInfo, PVP_RANK_FACTION)
  if type(info) ~= "table" then return end
  local function total(level) return level and level > 0 and itemNumber((api(M.GetTotalReputationForRenownLevel, PVP_RANK_FACTION, level)), 0, math.huge) or nil end
  local level, earned, weekRank, maxRank = num(info.renownLevel), num(info.renownReputationEarned), itemNumber(info.currentWeekProgressiveMaxLevel, 0, 1000), itemNumber(info.maxLevel, 0, 1000)
  local before = level == 0 and 0 or total(level)
  local left = itemNumber((api(C_SeasonInfo and C_SeasonInfo.GetTimeUntilCurrentPVPSeasonEnd)), 0, 10 ^ 9)
  local season = { number = itemNumber((api(GetCurrentArenaSeason)), 0, 1000), week = itemNumber(info.weekNumber, 0, 1000),
    points = before and earned and before + earned or nil, weekMaxRank = weekRank, weekMaxPoints = total(weekRank),
    maxRank = maxRank, maxPoints = total(maxRank), endsAt = left and left > 0 and math.floor((time() + left) / 3600 + 0.5) * 3600 or nil }
  local reward
  for at = (level or 100) + 1, math.min(maxRank or 0, 30) do
    local rows, texts = api(M.GetRenownRewardsForLevel, PVP_RANK_FACTION, at), {}
    for _, row in ipairs(type(rows) == "table" and rows or {}) do
      local text = type(row) == "table" and isPlainString(row.description) and boundedText((row.description:gsub("|T.-|t", ""):gsub("|A.-|a", "")
        :gsub("|H.-|h(.-)|h", "%1"):gsub("|cn[%w_]+:", ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|n", " "):gsub("[%c|]", " "):gsub("%s+", " ")), 160)
      if text and #texts < 6 then texts[#texts + 1] = text end
    end
    if type(rows) == "table" and rows[1] then reward = { rank = at, rewards = texts[1] and texts or nil }; break end
  end
  return next(season) and season or nil, reward
end
-- "PVP_RANK_9_1": the client's rank number, then 1 for Alliance and 0 for Horde.
function pvpLog.title(rank)
  if rank == 0 then return PVP_RANK_0_NAME end
  local first = Enum and Enum.PvPRanks and frame.number(Enum.PvPRanks.Rank_1)
  local side = api(UnitFactionGroup, "player")
  if not first or side ~= "Alliance" and side ~= "Horde" then return end
  local key = "PVP_RANK_" .. (first + rank - 1) .. "_" .. (side == "Alliance" and 1 or 0)
  local text = api(GetText, key, api(UnitSex, "player"))
  return isPlainString(text) and text ~= "" and text ~= key and text or _G[key]
end
local function bgBaseline()
  local marks, rep = {}, {}
  for _, id in ipairs(BG_MARKS) do marks[id] = itemNumber((frame.fetch("C_Item.GetItemCount|GetItemCount", id, true)), -1, 100000) end
  for _, id in ipairs(BG_FACTIONS) do
    local row = api(C_Reputation and C_Reputation.GetFactionDataByID, id)
    local value = type(row) == "table" and frame.number(row.currentStanding) or select(6, api(GetFactionInfoByID, id))
    if type(value) == "number" then rep[id] = value end
  end
  local points = pvpLog.rankPoints()
  local honor, honorMax = pvpLog.honor()
  return { marks = marks, rep = rep, honor = honor, honorCapped = honor and honorMax and honor >= honorMax or nil, points = points and points.earned, renown = points and points.level }
end
-- Rows show "First", "First-Surname" or "First-Realm". A namesake's score must never be saved as the player's,
-- so a row that names someone else is skipped, and two rows that cannot be told apart count as unknown.
local function ownScore()
  local function cells(killingBlows, honorableKills, deaths, honorGained)
    local num = frame.number
    return { killingBlows = num(killingBlows), honorableKills = num(honorableKills), deaths = num(deaths), honorGained = num(honorGained) }
  end
  -- The game finds the player's own row by ID, so no other row is read and no namesake can be taken for the player.
  local guid = frame.fetch("UnitGUID", "player")
  local own = isPlainString(guid) and frame.fetch("C_PvP.GetScoreInfoByPlayerGuid", guid) or nil
  own = type(own) == "table" and cells(own.killingBlows, own.honorableKills, own.deaths, own.honorGained) or {}
  if next(own) then return own end
  local me, _, surname = api(UnitName, "player"), api(UnitFullName, "player")
  surname = isPlainString(surname) and surname:gsub("[%s%-]", "") or ""
  local found, count = nil, 0
  for i = 1, math.min(itemNumber((api(GetNumBattlefieldScores)), -1, 200) or 0, 200) do
    local name, killingBlows, honorableKills, deaths, honorGained = api(GetBattlefieldScore, i)
    local first, rest = (isPlainString(name) and name or ""):match("^([^%s%-]+)(.*)$")
    rest = rest and rest:gsub("[%s%-]", "")
    if first and first == me and (rest == "" or surname == "" or rest == surname) then
      found = cells(killingBlows, honorableKills, deaths, honorGained)
      if rest ~= "" and rest == surname then return found end
      count = count + 1
    end
  end
  return count == 1 and found or nil
end
local function finishMatch(match)
  local now, after = time(), bgBaseline()
  local base = match.base or {}
  local row = { map = match.map, startedAt = match.startedAt, endedAt = match.endedAt or now, queueSeconds = match.queueSeconds,
    durationSeconds = match.durationSeconds or ((match.endedAt or now) - match.startedAt), result = match.result, winner = match.winner }
  for k, v in pairs(match.score or {}) do row[k] = v end
  -- The scoreboard's Honor column can stay at 0 for a whole match, so 0 there proves nothing.
  -- Spending, the Honor cap or an unreadable currency leave the gain unknown.
  if base.honor and after.honor and after.honor >= base.honor and not after.honorCapped then
    row.honorChange = after.honor - base.honor
  end
  if not (itemNumber(row.honorGained, 0, math.huge)) then row.honorGained = row.honorChange end
  if base.points and after.points then
    -- A rank-up resets the bar: count the threshold crossed rather than a negative delta.
    row.rankPointsGained = after.renown == base.renown and after.points - base.points or nil
  end
  -- An empty list says that nothing was gained, so it needs every count, before and after the match.
  local marks, rep, marksRead, repRead = {}, {}, true, next(after.rep) ~= nil
  for _, id in ipairs(BG_MARKS) do marksRead = marksRead and after.marks[id] and base.marks and base.marks[id] and true or false end
  for id in pairs(after.rep) do repRead = repRead and base.rep and base.rep[id] and true or false end
  for id, count in pairs(after.marks) do
    local gained = count - (base.marks and base.marks[id] or count)
    if gained ~= 0 then marks[#marks + 1] = { id, gained } end
  end
  for id, value in pairs(after.rep) do
    local gained = value - (base.rep and base.rep[id] or value)
    if gained ~= 0 then rep[#rep + 1] = { id, gained } end
  end
  table.sort(marks, function(a, b) return a[1] < b[1] end)
  table.sort(rep, function(a, b) return a[1] < b[1] end)
  row.marks, row.reputation = (marks[1] or marksRead) and marks or nil, (rep[1] or repRead) and rep or nil
  chardb.pvpMatches = type(chardb.pvpMatches) == "table" and chardb.pvpMatches or {}
  table.insert(chardb.pvpMatches, row)
  while #chardb.pvpMatches > 20 do table.remove(chardb.pvpMatches, 1) end
end
function pvpLog.track()
  if not (chardb and has("GetBattlefieldStatus")) then return end
  local state = chardb.bg or {}
  chardb.bg = state
  local faction = api(UnitFactionGroup, "player")
  local mine = faction == "Horde" and 0 or faction == "Alliance" and 1 or nil
  local active
  for i = 1, math.min(itemNumber((api(GetMaxBattlefieldID)), 0, 10) or 3, 10) do
    local status, map = api(GetBattlefieldStatus, i)
    if status == "queued" then
      state.queuedAt = state.queuedAt or time()
    elseif status == "active" then
      active = i
      if not state.match then
        local waited = itemNumber((api(GetBattlefieldTimeWaited, i)), -1, 1e9)
        state.match = { map = isPlainString(map) and map or nil, startedAt = time(), base = bgBaseline(),
          queueSeconds = waited and waited > 0 and math.floor(waited / 1000) or (state.queuedAt and time() - state.queuedAt) or nil }
        state.queuedAt = nil
      end
    end
  end
  local match = state.match
  if match and active then
    -- 0 Horde, 1 Alliance, any other number a draw, nil while it goes on.
    local winner = frame.number(frame.fetch("GetBattlefieldWinner"))
    if winner and not match.result then
      match.winner = winner
      match.result = mine and (winner == mine and "win" or winner == 1 - mine and "loss") or "unknown"
      match.endedAt = time()
      local ms = itemNumber((api(GetBattlefieldInstanceRunTime)), 0, 1e10)
      match.durationSeconds = ms and ms > 0 and math.floor(ms / 1000) or nil
    end
    local score = ownScore()
    if score then match.score = score end
  elseif match and not active then
    -- Left the battleground: marks and reputation have been awarded by now. A match left
    -- unfinished by a disconnect hours ago has no trustworthy duration or rewards, so drop it.
    state.match = nil
    if not match.result and time() - match.startedAt > 7200 then return end
    finishMatch(match)
    return true
  end
end
end

local function collectPvp()
  local today = api(GetPVPSessionStats)
  local yesterday = api(GetPVPYesterdayStats) -- the second value is dishonorable kills, not honor
  local week, weekHonor = api(GetPVPThisWeekStats)
  local lifetime = api(GetPVPLifetimeStats)
  -- Forever exposes rank through the PvP renown track and spendable Honor as a currency.
  local rank = itemNumber((api(C_MajorFactions and C_MajorFactions.GetCurrentRenownLevel, PVP_RANK_FACTION)), -1, 15)
  local rankName = rank and pvpLog.title(rank)
  if not rank then
    local rankID = itemNumber((api(UnitPVPRank, "player")), -1, 19)
    if rankID then
      local number
      rankName, number = api(GetPVPRankInfo, rankID)
      -- Classic IDs 5 through 18 encode ranks 1 through 14.
      rank = itemNumber(number, -5, 15) or (rankID >= 5 and rankID - 4 or rankID == 0 and 0 or nil)
    end
  end
  local honor, honorMax = pvpLog.honor()
  local season, nextReward = pvpLog.season()
  local kills = { lifetime = lifetime, session = today, yesterday = yesterday, week = week }
  local data = {
    honorableKills = next(kills) and kills or nil, rank = rank, rankName = isPlainString(rankName) and rankName or nil,
    rankProgress = api(GetPVPRankProgress), weekHonor = weekHonor,
    honor = honor, honorMax = honorMax, rankPoints = pvpLog.rankPoints(), season = season, nextReward = nextReward,
    matches = chardb and type(chardb.pvpMatches) == "table" and chardb.pvpMatches[1] and chardb.pvpMatches or nil,
  }
  if next(data) then return data end
  return nil, "no honor API"
end

local function readableAchievementValue(value, kind)
  return type(value) == kind and not api(issecretvalue, value)
end

local function achievementNumber(value)
  return readableAchievementValue(value, "number") and value >= 0 and value < 2^53 and value % 1 == 0
end

local function achievementQuantity(value)
  if readableAchievementValue(value, "number") and math.abs(value) < 2^53 then return value end
end

local function legacyChallenge(id)
  local readID, _, _, completed, month, day, year, _, flags, _, _, _, earnedByMe = api(GetAchievementInfo, id)
  if not achievementNumber(readID) or readID ~= id or not readableAchievementValue(completed, "boolean") then return end
  local row = { id = id, completed = completed }
  -- GetAchievementInfo flags include the account-wide bit (0x20000).
  if achievementNumber(flags) then row.accountWide = math.floor(flags / 0x20000) % 2 == 1 end
  if readableAchievementValue(earnedByMe, "boolean") then row.wasEarnedByMe = earnedByMe end
  if row.accountWide == false and row.wasEarnedByMe ~= nil then row.completed = row.wasEarnedByMe end
  if row.completed then
    if achievementNumber(year) and achievementNumber(month) and achievementNumber(day)
      and year < 10000 and month >= 1 and month <= 12 and day >= 1 and day <= 31 then
      if year < 100 then year = year + 2000 end
      row.date = year * 10000 + month * 100 + day
    end
    return row
  end
  local count = api(GetAchievementNumCriteria, id)
  if achievementNumber(count) and count <= 64 and type(GetAchievementCriteriaInfo) == "function" then
    local mark = frame.unread
    row.criteriaCount, row.criteria = count, {}
    for i = 1, count do
      local _, _, done, have, need, _, _, _, _, criterionID = api(GetAchievementCriteriaInfo, id, i)
      if readableAchievementValue(done, "boolean") then
        row.criteria[#row.criteria + 1] = { i = i, done = done,
          have = achievementQuantity(have), need = achievementQuantity(need),
          id = achievementNumber(criterionID) and criterionID > 0 and criterionID or nil }
      end
    end
    row.criteria = frame.listed(row.criteria, mark)
  end
  return row
end

local function collectLegacyChallenges()
  if type(GetAchievementInfo) ~= "function" or type(addon.legacyChallengeIDs) ~= "table" then
    return nil, "no Legacy challenge API or catalog"
  end
  local rows = {}
  for _, ids in ipairs(addon.legacyChallengeIDs) do
    for _, id in ipairs(ids) do
      local row = legacyChallenge(id)
      if row then rows[#rows + 1] = row end
    end
  end
  if #rows == 0 then return nil, "no readable Legacy challenges" end
  return { items = rows }
end

frame.zeroCounts = {}
local function collectCollections()
  local data = {}
  local mountIDs = api(C_MountJournal and C_MountJournal.GetMountIDs)
  if readableAchievementValue(mountIDs, "table") then
    local known, collected = 0, 0
    for _, id in ipairs(mountIDs) do
      -- The journal hides mounts this character can never use, and leaves them out of its own count.
      local hidden, owned = select(10, api(C_MountJournal.GetMountInfoByID, id))
      if not readableAchievementValue(owned, "boolean") or api(issecretvalue, hidden) then known = nil; break end
      known = known + 1
      if owned and not hidden then collected = collected + 1 end
    end
    if known and known > 0 then data.mounts = collected end
  elseif not C_MountJournal then
    data.mounts = achievementQuantity(api(GetNumCompanions, "MOUNT"))
  end
  -- With a pet journal the old companion list is always empty, so its 0 says nothing.
  if C_PetJournal then data.battlePets = achievementQuantity((select(2, api(C_PetJournal.GetNumPets))))
  else data.companionPets = achievementQuantity(api(GetNumCompanions, "CRITTER")) end
  data.toys = achievementQuantity(api(C_ToyBox and C_ToyBox.GetNumLearnedDisplayedToys))
  -- A journal that has not loaded also counts 0. Keep the last record until a second read agrees.
  local unsure
  for field, count in pairs(data) do
    frame.zeroCounts[field] = count == 0 and (frame.zeroCounts[field] or time()) or nil
    unsure = unsure or count == 0 and time() - frame.zeroCounts[field] < 60
  end
  if unsure then frame.journalSoon("collections", 60); return nil, "unsure" end
  if next(data) then return data end
  return nil, "no collection counts"
end

local function collectCombatIdentity()
  local player = api(UnitGUID, "player")
  if type(player) ~= "string" then return nil, "no player GUID API" end
  local instance, kind = api(GetInstanceInfo)
  -- Helpers record a fight, group included, only when the instance is named. China realms never name it.
  return { player = player, pet = api(UnitGUID, "pet"),
    instance = not frame.china and (kind == "raid" or kind == "party") and instance or nil }
end

local collectors = {
  craftCooldowns = crafting.collect,
  player = function()
    local data = collectPlayer()
    data.group = collectGroup()
    return data
  end, quests = collectQuests, skills = collectSkills,
  recipes = collectRecipes, bags = collectBags, bank = collectBank, mail = collectMail,
  lockouts = collectLockouts, prices = collectPrices, pos = collectPos, equip = collectEquip, rep = collectRep, talents = collectTalents, legacy = collectLegacy,
  exploration = collectExploration, legacyChallenges = collectLegacyChallenges,
  stats = collectStats, pet = collectPet, auras = collectAuras, meta = collectMeta, travel = collectTravel, repair = collectRepair,
  actionbars = collectActionbars, macros = collectMacros, spellbook = collectSpellbook, pvp = collectPvp,
  collections = collectCollections, combatIdentity = collectCombatIdentity,
}

-- Copy.lua reads the current state through these. They only read; run() is what logs and saves.
if type(addon) == "table" then
  addon.copySource = { equip = collectEquip, stats = collectStats, talents = collectTalents, skills = collectSkills, rep = collectRep,
    quests = collectQuests, containers = containerLists, slots = containerSlots, item = containerItem, owner = characterKey }
end

local schedule
frame.good, frame.raised = {}, {} -- kinds whose last read arrived, and kinds whose last read failed
local achievementCombat = false
local function achievementLocked() return achievementCombat or api(InCombatLockdown) end
-- Kinds whose last read was refused or hidden. Sent when that changes. rereadHidden tries them again.
frame.hiddenReads = {}
function frame.setHidden(kind, hidden, partialBuffs)
  local changed = (frame.hiddenReads[kind] or false) ~= hidden
  if kind == "auras" then
    changed = changed or frame.partialBuffs ~= partialBuffs
    frame.partialBuffs, frame.buffsReadAt = partialBuffs, partialBuffs and time()
  end
  if not changed then return end
  frame.hiddenReads[kind] = hidden or nil
  local kinds = {}
  for _, name in ipairs({ "auras", "stats" }) do if frame.hiddenReads[name] then kinds[#kinds + 1] = name end end
  supplement("hiddenNow", { kinds = kinds, partialBuffs = frame.partialBuffs, readAt = frame.buffsReadAt }, time(), activeSinks())
end
function frame.rereadHidden(delay)
  for kind in pairs(frame.hiddenReads) do schedule(kind, delay) end
end
local function run(kind)
  if kind == "mail" and not mailboxOpen then return end -- read only while the mailbox is open
  if kind == "bank" and not bankOpen then return end
  frame.good[kind] = nil -- until this read arrives
  if kind == "legacyChallenges" and achievementLocked() then
    pending[kind] = true
    return
  end
  if kind == "legacyChallenges" then pending[kind] = nil end
  if kind == "legacy" then schedule("legacyChallenges", 5) end
  if (kind == "talents" or kind == "stats" or kind == "auras" or kind == "craftCooldowns" or kind == "spellbook" or kind == "travel" or kind == "actionbars" or kind == "macros"
    or kind == "skills" or kind == "rep" or kind == "meta" or kind == "pvp")
    and api(InCombatLockdown) then
    pending[kind] = true
    return
  end
  -- Every shot and every reagent used changes the bags. One read after the fight says the same.
  if kind == "bags" and api(InCombatLockdown) then
    crafting.dirtyBags, pending.bags = true, true
    return
  end
  if kind == "recipes" and not api(crafting.foreignWindow) then crafting.unreadable = true end
  if kind == "skills" then crafting.ready = false end
  if kind == "bags" then crafting.dirtyBags = true end
  local ok, data, reason = pcall(collectors[kind])
  frame.raised[kind] = not ok or nil
  if kind == "recipes" then
    if not ok and api(InCombatLockdown) then ok, data, reason, pending.recipes = true, nil, "combat", true end
    crafting.result(data, reason)
  end
  if kind == "bank" and (not ok or not data) then
    -- Older helpers can clear the last bank on bank.unavailable. Leave both sinks untouched.
    if bankRetries > 0 then bankRetries = bankRetries - 1; schedule("bank", 1) end
    return
  end
  if not ok then
    -- Values can be restricted in combat on newer clients: retry afterwards.
    if kind ~= "repair" then pending[kind] = true end
    emit("error", { kind = kind, err = "collector_failed", combat = api(InCombatLockdown) }, true)
    return
  end
  if kind == "craftCooldowns" then
    if data then schedule(kind, 0) end -- continue a large roster on the next frame
    return
  end
  if kind == "talents" then refreshGearAdvice(data) end
  if kind == "skills" then
    if data and not data.skills and not frame.professionsCheck then
      frame.professionsCheck = true
      C_Timer.After(30, function() frame.professionsWaited = true; schedule("skills", 0) end)
    end
    if data then crafting.replay(data.skills or {}) end
    if crafting.skills(data) then schedule("craftCooldowns", 1) end
    -- A partial startup roster would also look like removal to the server.
    if not crafting.ready and GetProfessions and GetProfessionInfo and next(chardb.craftPublished or {}) then return end
  elseif kind == "recipes" and (data or reason == "no learned recipes") then schedule("craftCooldowns", 1)
  elseif kind == "bags" then
    crafting.dirtyBags = nil
    schedule("craftCooldowns", 1)
  end
  if travelInputs[kind] ~= nil then
    travelInputs[kind] = data or false
    if not frame.syncStep then schedule("travel") end -- a sync sends it once, from every input
  end
  if kind == "recipes" then
    -- The list can load after the window opens without another event.
    crafting.emptyReads = data == nil and (reason == "no learned recipes" or reason == "loading") and (crafting.emptyReads or 0) + 1 or nil
    if crafting.emptyReads and crafting.emptyReads <= 3 then schedule("recipes", 2 ^ (crafting.emptyReads - 2)); return end
    -- crafting.watch goes on reading and says once why no list came.
    if data == nil and crafting.visit and (crafting.emptyReads or reason == "combat") then return end
  end
  if data == nil then
    if reason == "hidden" then
      -- "unavailable" would make every helper delete the last good record. Keep it, and say that newer values are hidden.
      pending[kind] = true
      if kind == "auras" then lastHash.auras, frame.timers.auras = nil, nil end
      frame.setHidden(kind, true)
      return
    end
    if reason == "unsure" then return end
    -- The same buffs read again afterwards must be sent again, or the answer stays "unavailable".
    if kind == "auras" then lastHash.auras, frame.timers.auras = nil, nil end
    emit(kind .. ".unavailable", { reason = reason })
    return
  end
  if kind == "recipes" then
    chardb.recipes = chardb.recipes or {}
    chardb.recipes[data.profession] = data
    crafting.publishRecipes(data, reason) -- successful collector returns the color vector second
    if api(InCombatLockdown) then pending.prices = true; return end
    schedule("prices", 2) -- reagent and product prices for the recipes just read
    return
  end
  if kind == "rep" then frame.rememberFactions(data) end
  if (kind == "meta" or kind == "travel" or kind == "auras") and frame.sameTimers(kind, data) then frame.good[kind] = true return end
  if kind == "auras" and data.partial then
    -- Older servers infer absence even from a stale native list. Withdraw it before
    -- sending the readable rows and their warning together through released helpers.
    emit("auras.unavailable", { reason = "partial" })
    frame.setHidden(kind, true, data.buffs)
    return
  end
  -- Timers only collect. emit compares the serialized content before writing.
  local due = pending[kind]
  pending[kind] = nil
  emit(kind, data, kind == "repair" or kind == "pvp")
  frame.good[kind] = not pending[kind] or nil -- emit asks for another read when a hidden value stopped it
  pending[kind] = pending[kind] or due
  if kind == "auras" or kind == "stats" then frame.setHidden(kind, false) end
  -- Item info loads on demand: read the equipment once more after the client has cached it.
  if kind == "equip" and equipLevelsMissing and not equipRetrying and C_Timer and C_Timer.After then
    equipRetrying = true
    C_Timer.After(3, function() run("equip"); equipRetrying = nil end)
  end
end

-- A cooldown or a buff that only counts down is not news: the last record already says when it ends.
frame.sameTimers = function(kind, data)
  local rows, left, ends = kind == "meta" and { data.hearthCooldown } or kind == "auras" and data.buffs or data.options or {}, {}, {}
  for i, row in pairs(rows) do
    left[i] = row.remainingSeconds
    if left[i] and left[i] > 0 then row.remainingSeconds, ends[i] = 1, time() + left[i] end
  end
  local ok, body = pcall(json, data)
  for i in pairs(ends) do rows[i].remainingSeconds = left[i] end
  if not ok then return end
  local sent = frame.timers[kind]
  local same = sent and sent.body == body
  for i, at in pairs(ends) do same = same and math.abs(at - sent.ends[i]) <= 2 end
  if not same then frame.timers[kind] = { body = body, ends = ends } end
  return same
end
frame.timers = {}

-- Coalesce bursts of events into one read per kind.
local scheduled = {}
schedule = function(kind, delay)
  if scheduled[kind] then return end
  local function collect()
    if scheduled[kind] ~= collect then return end
    -- A corpse changes bags, gold and quests at once: read one of them per frame.
    if frame.reading then C_Timer.After(0, collect); return end
    -- Travel is made from these three. After a swap, half of them would describe an item in two places.
    if kind == "travel" and (scheduled.bags or scheduled.equip or scheduled.spellbook) then C_Timer.After(0.1, collect); return end
    frame.reading = true
    C_Timer.After(0, function() frame.reading = nil end)
    scheduled[kind] = nil
    frame.timed(kind, run, kind)
  end
  scheduled[kind] = collect
  C_Timer.After(delay or 0.5, collect)
end

-- One visit per profession shown in the window. The events of the old and the new side tab can come in any order and a
-- list can load late, so for 20 seconds compare the open profession with the one that was read.
crafting.captured = {}
function crafting.openProfession()
  local base = api(C_TradeSkillUI and C_TradeSkillUI.GetBaseProfessionInfo)
  if type(base) ~= "table" then return end
  return itemNumber(base.professionID, 0, 2^31), boundedText(base.professionName, 60)
end

-- One record per profession and session. Every helper keeps the last good list when it reads this kind.
function crafting.missed(visit, reason)
  local key = visit.id or "unknown"
  if visit.read or crafting.captured[key] or visit.reason == "no trade skill API" then return end
  crafting.captured[key] = true
  emit("error", { kind = "recipes", err = "no_list", professionID = visit.id, name = visit.name, ids = visit.ids, learned = visit.learned,
    reason = visit.combat and "combat" or reason, last = visit.reason, changing = api(C_TradeSkillUI and C_TradeSkillUI.IsDataSourceChanging) == true,
    seconds = math.floor((api(GetTime) or 0) - visit.at), events = table.concat(visit.events, " ") }, true)
  if visit.id then
    frame.readFailed({ kind = "recipes", id = visit.id, at = time(), listed = visit.ids, read = visit.learned,
      reason = visit.combat and "combat" or reason })
  end
end

function crafting.watch(visit)
  C_Timer.After(1, function()
    if crafting.visit ~= visit then return end
    local id = crafting.openProfession()
    if id and id ~= visit.id then crafting.visited("poll"); run("recipes"); return end
    -- Values hidden in combat stay hidden until it ends. PLAYER_REGEN_ENABLED goes on from here.
    visit.waiting = visit.combat and api(InCombatLockdown) or nil
    if visit.waiting then return end
    visit.tries = visit.tries + 1
    if id and id ~= visit.read and not scheduled.recipes then run("recipes") end
    if visit.tries >= 20 then return crafting.missed(visit, "timeout") end
    crafting.watch(visit)
  end)
end

function crafting.visited(event)
  local id, name = crafting.openProfession()
  local visit = crafting.visit
  if event == "TRADE_SKILL_SHOW" or not visit or (id and id ~= visit.id) then
    local other = visit and visit.id ~= id and visit or nil
    if other then crafting.missed(other, "switched") end
    visit = { id = id, name = name, at = api(GetTime) or 0, tries = 0, events = {}, replaces = other ~= nil }
    crafting.visit = visit
    crafting.watch(visit)
  end
  if #visit.events < 12 then visit.events[#visit.events + 1] = (event:gsub("^TRADE_SKILL_", "")) end
end

function crafting.result(data, reason)
  local visit = crafting.visit
  if data then crafting.captured[data.skillLine or data.profession] = true end
  if not visit then return end
  if data then visit.read = data.skillLine or data.profession
  elseif reason == "linked" or reason == "guild" or reason == "npc" then visit.read = visit.id or reason -- not the player's own
  end
  visit.reason, visit.combat = reason and not data and reason or nil, reason == "combat" or nil
end

-- True when the window really closed, not when the close of the previous side tab came after the new one opened.
function crafting.closed()
  local visit = crafting.visit
  if not visit then return true end
  if visit.replaces and (api(GetTime) or 0) - visit.at < 1 and crafting.openProfession() then
    visit.replaces, visit.read = false, nil
    return false
  end
  crafting.visit, pending.recipes = nil, nil
  C_Timer.After(1, function() crafting.missed(visit, "closed") end) -- a read that was due may still bring the list
  return true
end

local honorFrames = {}
local function hookHonorFrames()
  for _, name in ipairs({"HonorFrame", "PVPFrame", "PVPUIFrame", "PVPPlayerFrame", "CharacterHonorFrame", "PVPRankFrame"}) do
    local panel = _G[name]
    if panel and not honorFrames[panel] and type(panel.HookScript) == "function" then
      local ok = pcall(panel.HookScript, panel, "OnShow", function() schedule("pvp") end)
      if ok then honorFrames[panel] = true end
      if api(panel.IsShown, panel) then schedule("pvp") end
    end
  end
end

---------------------------------------------------------------------------
-- Events
---------------------------------------------------------------------------
local events = {
  QUEST_LOG_UPDATE = "quests", QUEST_ACCEPTED = "quests", QUEST_REMOVED = "quests",
  QUEST_TURNED_IN = "quests", UNIT_QUEST_LOG_CHANGED = "quests",
  SKILL_LINES_CHANGED = "skills", CHAT_MSG_SKILL = "skills",
  TRADE_SKILL_SHOW = "recipes", TRADE_SKILL_LIST_UPDATE = "recipes", TRADE_SKILL_DATA_SOURCE_CHANGED = "recipes", TRADE_SKILL_UPDATE = "recipes",
  NEW_RECIPE_LEARNED = "recipes", CRAFT_SHOW = "recipes", CRAFT_UPDATE = "recipes",
  BAG_UPDATE_DELAYED = "bags", PLAYER_MONEY = "bags",
  GUILDBANKFRAME_OPENED = "guildbank", GUILDBANKFRAME_CLOSED = "guildbank",
  GUILDBANKBAGSLOTS_CHANGED = "guildbank", GUILDBANK_UPDATE_TABS = "guildbank",
  PLAYER_INTERACTION_MANAGER_FRAME_SHOW = "guildbank", PLAYER_INTERACTION_MANAGER_FRAME_HIDE = "guildbank",
  BANKFRAME_OPENED = "bank", PLAYERBANKSLOTS_CHANGED = "bank", BANK_TABS_CHANGED = "bank", BAG_UPDATE = "bank",
  UPDATE_INSTANCE_INFO = "lockouts",
  PLAYER_LEVEL_UP = "player", ZONE_CHANGED_NEW_AREA = "player", PLAYER_XP_UPDATE = "player",
  GROUP_ROSTER_UPDATE = "player", PARTY_LEADER_CHANGED = "player", PLAYER_ROLES_ASSIGNED = "player",
  ZONE_CHANGED = "pos", ZONE_CHANGED_INDOORS = "pos",
  MAP_EXPLORATION_UPDATED = "exploration",
  PLAYER_EQUIPMENT_CHANGED = "equip", UPDATE_INVENTORY_DURABILITY = "equip",
  ACTIONBAR_SLOT_CHANGED = "actionbars", UPDATE_BINDINGS = "actionbars", UPDATE_SHAPESHIFT_FORMS = "actionbars", UPDATE_MACROS = "macros", SPELLS_CHANGED = "spellbook",
  PLAYER_PVP_KILLS_CHANGED = "pvp", PLAYER_PVP_RANK_CHANGED = "pvp", HONOR_XP_UPDATE = "pvp", PLAYER_ENTERING_BATTLEGROUND = "pvp",
  HONOR_LEVEL_UPDATE = "pvp", HONOR_CURRENCY_UPDATE = "pvp", CHAT_MSG_COMBAT_HONOR_GAIN = "pvp",
  ACHIEVEMENT_EARNED = "legacyChallenges", NEW_MOUNT_ADDED = "collections", NEW_PET_ADDED = "collections", NEW_TOY_ADDED = "collections",
  CRITERIA_UPDATE = "legacyChallenges",
  PET_TRAINING_POINTS_CHANGED = "pet", PET_UI_UPDATE = "pet", PET_BAR_UPDATE = "pet", PET_TALENT_UPDATE = "pet",
  CURRENCY_DISPLAY_UPDATE = "meta", HEARTHSTONE_BOUND = "meta", BAG_UPDATE_COOLDOWN = "meta", SPELL_UPDATE_COOLDOWN = "travel",
  TRAIT_CONFIG_UPDATED = "legacy", TRAIT_NODE_CHANGED = "legacy", TRAIT_TREE_CURRENCY_INFO_UPDATED = "legacy",
  PLAYER_SPECIALIZATION_CHANGED = "talents",
  CHARACTER_POINTS_CHANGED = "talents", PLAYER_TALENT_UPDATE = "talents", ACTIVE_TALENT_GROUP_CHANGED = "talents",
  UPDATE_FACTION = "rep", CHAT_MSG_COMBAT_FACTION_CHANGE = "rep",
}

-- Position: checked every 10 s, written only after moving 0.8 map units or changing map,
-- so standing still costs nothing and each write stays a small record.
local POS_STEP, lastPos = 0.8, nil
local function posTick()
  local ok, p = pcall(collectPos)
  if not ok or not p then return end
  if lastHash.pos and lastPos and lastPos.mapID == p.mapID and lastPos.zone == p.zone and lastPos.subzone == p.subzone
    and lastPos.instanceID == p.instanceID and lastPos.instance == p.instance then
    if p.x == lastPos.x and p.y == lastPos.y then return end
    if p.x and p.y and lastPos.x and lastPos.y and math.abs(lastPos.x - p.x) + math.abs(lastPos.y - p.y) < POS_STEP then return end
  end
  lastPos = p
  emit("pos", p)
end

-- The client takes 5 LoggingCombat calls per 10 seconds, counted over every addon and /combatlog. Above that
-- it returns nil and changes nothing. So call it only to switch, check each switch, and retry a refused one.
local combatLog = {}
function combatLog.read()
  local on = api(C_ChatInfo and C_ChatInfo.IsLoggingCombat)
  if type(on) ~= "boolean" then on = api(LoggingCombat) end
  return on -- nil: unknown
end

-- Leave it off until the player asks, in later sessions too. The client saves this at logout, disconnect or
-- /reload. A crash loses everything an addon stored since then, and no addon API writes to disk sooner.
function combatLog.stop()
  if not db.combatlog then return end
  local known = db.combatStopped
  db.combatStopped, combatLog.confirmed, db.combatOwned = true, nil, nil
  if not known and type(addon) == "table" and addon.notice then addon.notice("logOff") end
end

-- It was on during this visit and somebody switched it off. Look before leaving, reloading or logging out:
-- after that nobody can tell who did it.
function combatLog.check()
  if combatLog.confirmed and combatLog.read() == false then combatLog.stop() end
end

-- /combatlog calls LoggingCombat(true or false), so this sees it anywhere, also in the open world. Our own
-- switches and those of another addon are not the player's. The nearest addon file on the stack names the caller.
if type(hooksecurefunc) == "function" and type(LoggingCombat) == "function" and not frame.china then
  pcall(hooksecurefunc, "LoggingCombat", function(value)
    if value == nil or combatLog.own or not db then return end
    for name in (api(debugstack) or ""):gmatch("AddOns[/\\]([^/\\%]]+)") do
      if name ~= ADDON_NAME then
        if not name:find("^Blizzard_") then return end
        break
      end
    end
    if value then db.combatStopped, db.combatOwned, combatLog.settled = nil, nil, nil else combatLog.stop() end
  end)
end

function combatLog.update(recheck)
  if not (has("LoggingCombat") and has("IsInInstance")) then return end
  local _, itype = api(IsInInstance)
  if type(itype) ~= "string" then return end
  local want = not frame.china and db.combatlog and (itype == "party" or itype == "raid") or false
  if (combatLog.settled == want or combatLog.retrying) and not recheck then return end
  combatLog.settled = nil
  combatLog.check()
  if not want then combatLog.announce, combatLog.confirmed = nil, nil end
  if want and db.combatStopped then combatLog.settled = want; return end
  if want or db.combatOwned then
    local on = combatLog.read()
    if on ~= nil and (on and true or false) ~= want then
      combatLog.own = true
      on = api(LoggingCombat, want)
      combatLog.own = nil
      if on ~= nil and (on and true or false) == want then
        db.combatOwned = want or nil
        if want and combatLog.announce and type(addon) == "table" and addon.notice then addon.notice("logOn") end
      end
    elseif on == false then db.combatOwned = nil end
    if on == nil then
      if not combatLog.retrying and C_Timer and C_Timer.After then
        combatLog.retrying = true
        C_Timer.After(11, function() combatLog.retrying = nil; combatLog.update() end)
      end
      return
    end
    combatLog.announce, combatLog.confirmed = nil, want or nil
  end
  combatLog.settled = want
end

if type(addon) == "table" and not frame.china then
  function addon.combatLogEnabled(value)
    if value ~= nil then
      db.combatlog, combatLog.announce = value and true or false, value or nil
      db.combatStopped, combatLog.confirmed = nil, nil
      combatLog.update(true)
    end
    return db.combatlog and not db.combatStopped
  end
end

local function capabilities()
  local caps = {}
  for _, p in ipairs({ "C_QuestLog.GetQuestObjectives", "GetQuestLogLeaderBoard", "C_QuestLog.GetInfo",
    "GetProfessions", "GetSkillLineInfo", "C_TradeSkillUI.GetAllRecipeIDs", "C_TradeSkillUI.GetRecipeSchematic",
    "GetTradeSkillInfo", "GetCraftInfo", "C_Container.GetContainerItemInfo", "GetSavedInstanceInfo",
    "ConsoleEcho", "C_Log.LogMessage", "LoggingChat", "LoggingCombat", "issecretvalue", "Auctionator.API.v1.GetAuctionPriceByItemID",
    "UnitRangedAttackPower", "UnitAttackPower", "GetRangedCritChance", "GetCritChance", "GetHitModifier", "GetRangedHitModifier",
    "UnitRangedDamage", "UnitAttackSpeed", "UnitStat", "UnitArmor", "UnitResistance", "UnitHealthMax", "UnitPowerMax", "UnitManaMax",
    "GetCombatRatingBonus", "GetInventoryItemLink", "C_Item.GetDetailedItemLevelInfo", "GetDetailedItemLevelInfo",
    "C_Item.GetItemInfo", "GetItemInfo", "C_Item.GetItemStats", "GetItemStats", "C_Item.GetItemSetInfo", "GetItemSetInfo",
    "GetInventoryItemDurability", "GetRepairAllCost",
    "UnitCreatureFamily", "GetPetHappiness", "GetPetLoyalty", "GetPetTalentPoints", "GetPetTrainingPoints",
    "C_PetInfo.GetPetHappiness", "C_PetInfo.GetPetLoyalty", "C_PetInfo.GetPetTrainingPoints",
    "HasPetSpells", "GetSpellBookItemName", "C_SpellBook.HasPetSpells", "Enum.SpellBookSpellBank.Pet", "C_Spell.GetSpellSubtext",
    "GetPetActionInfo", "GetUnspentTalentPoints", "Enum.TraitConfigType", "C_Traits.GetConfigsByType",
    "C_UnitAuras.GetAuraDataByIndex", "UnitBuff", "GetBindLocation", "C_CurrencyInfo.GetCurrencyListInfo", "GetCurrencyListInfo",
    "C_Container.GetItemCooldown", "GetItemCooldown", "GetInventoryItemCooldown", "C_Spell.GetSpellCooldown", "GetSpellCooldown",
    "GetActionInfo", "GetNumMacros", "GetMacroInfo", "GetNumSpellTabs", "GetSpellTabInfo", "GetSpellBookItemInfo", "GetFlyoutInfo", "GetFlyoutSlotInfo",
    "C_SpellBook.GetNumSpellBookSkillLines", "C_SpellBook.GetSpellBookItemInfo", "C_SpellBook.IsSpellBookItemLowRank", "UnitUsesAmmo", "UnitGUID",
    "GetPVPLifetimeStats", "GetPVPSessionStats", "GetPVPYesterdayStats", "GetPVPThisWeekStats", "UnitPVPRank", "GetPVPRankInfo",
    "GetPVPRankProgress", "UnitHonor", "GetHonorCurrency", "GetNumCompletedAchievements", "GetTotalAchievementPoints",
    "GetNumCompanions", "C_MountJournal.GetMountIDs", "C_MountJournal.GetMountInfoByID", "C_PetJournal.GetNumPets",
    "C_ToyBox.GetNumLearnedToys", "GetInboxNumItems", "GetInboxHeaderInfo", "GetInboxItem", "GetInboxItemLink",
    "GetInboxInvoiceInfo", "UnitDetailedThreatSituation", "GetGuildInfo", "GetCurrentGuildBankTab",
    "GetNumGuildBankTabs", "GetGuildBankTabInfo", "GetGuildBankItemInfo", "GetGuildBankItemLink", "C_GuildBank.IsGuildBankEnabled" }) do
    caps[p] = has(p)
  end
  return caps
end

-- Writes one marker per channel. The companion reports which log files received
-- which marker and how late. The unpadded C_Log marker goes first; the padded one
-- follows 10 s later, so its arrival time shows whether padding is needed.
local function probe(announce)
  local token = string.format("%s-%d", session, time())
  local function mark(name) return string.format("%s PROBE %s sink=%s t=%d", PREFIX, token, name, time()) end
  if C_Log and C_Log.LogMessage then pcall(C_Log.LogMessage, mark("clog-nopad")) end
  if db.sinks.chat then writeLine("chat", mark("chat")) end
  for _, name in ipairs({ "hiddenchat", "frame", "console" }) do writeLine(name, mark(name)) end
  C_Timer.After(10, function() writeLine("clog", mark("clog-padded")) end)
  if announce then print("|cff88ccffForeverLink|r probe sent: " .. token) end
end

-- A record is written when its values change. That alone does not prove that an old record is still true: an event can be
-- missed, and a read can fail or wait for the end of a fight. So every two minutes, outside combat, these are read again,
-- one per frame. "checked" says when, and for which the record in the log is what the game shows. It has no values.
frame.checkKinds = { "player", "equip", "bags", "quests", "skills", "rep", "talents", "stats", "auras" }
function frame.sendChecked(at)
  local kinds, failed = {}, {}
  for _, kind in ipairs(frame.checkKinds) do if frame.good[kind] then kinds[#kinds + 1] = kind end end
  for kind in pairs(frame.raised) do failed[#failed + 1] = kind end
  table.sort(failed)
  supplement("checked", { readAt = at, kinds = kinds, failed = failed[1] and failed or nil }, time(), activeSinks())
end
function frame.checkNow(done)
  -- A sync reads everything and reports it itself.
  if frame.syncStep or frame.checking then return done() end
  frame.checkDue = api(InCombatLockdown) and true or nil
  if frame.checkDue then return done() end
  frame.checking = true
  local at, i = time(), 0
  local function look(kind)
    -- The values of the last record need no second look from everything that run() sets off.
    local ok, same = pcall(function()
      -- The same links and durability as at the last read, so no tooltip has to be opened again.
      if kind == "equip" and frame.good.equip and frame.worn and frame.worn == frame.wornNow() then return true end
      local data = kind ~= "auras" and collectors[kind]()
      return data and (kind ~= "skills" or data.skills) and lastHash[kind] == json(data)
    end)
    if ok and same then frame.good[kind], frame.raised[kind] = true, nil else run(kind) end
  end
  local function step()
    i = i + 1
    frame.checkDue = (api(InCombatLockdown) or frame.syncStep) and true or nil
    if frame.checkKinds[i] and not frame.checkDue then
      C_Timer.After(0, step)
      pcall(frame.timed, "check", look, frame.checkKinds[i])
      return
    end
    frame.checking = nil
    if not frame.checkDue then pcall(frame.sendChecked, at) end
    done()
  end
  step()
end

local function fullSync()
  local began = time()
  if not frame.ownerSent and isPlainString(api(UnitGUID, "player")) then lastHash.player = nil end
  local kinds = { "player", "pos", "equip", "rep", "talents", "legacy", "quests", "skills", "bags", "lockouts", "prices",
    "stats", "pet", "auras", "meta", "actionbars", "macros", "spellbook", "pvp", "collections" }
  -- One read per frame: all of them at once is a visible stutter after a loading screen.
  local i = 0
  local function step()
    if frame.syncStep ~= step then return end -- a later sync took over
    i = i + 1
    if kinds[i] then
      pcall(frame.timed, kinds[i], run, kinds[i])
      C_Timer.After(0, step)
      return
    end
    frame.syncStep = nil
    schedule("travel")
    frame.checkDue = nil
    pcall(frame.sendChecked, began)
    crafting.synced = true
    schedule("exploration", 2)
    frame.repriceAuctions()
    if chardb.auctions then emit("auctions", {houses = chardb.auctions}) end
    if chardb.pendingAuctions then emitAuctionPending(time()) end
    frame.sendBids()
    if chardb.auctionInboxSeen then emitAuctionResults(characterKey()) end
  end
  frame.syncStep = step
  step()
end

-- A record counts as sent once it is written, so one that never reached the server is not written again until it changes.
-- /flk sync forgets what was sent. The records outside fullSync go out here, one at a time.
function frame.resend()
  for kind in pairs(lastHash) do lastHash[kind] = nil end
  frame.statisticsDue, frame.mobsSent = nil, nil
  frame.vendorDirty, frame.vendorSent = next(frame.history("vendors").rows) ~= nil, nil
  for _, row in pairs(containerUse.layouts) do row.sent, row.sentAt = nil, nil end
  local wait = 1
  for _, name in ipairs({ "bossHealth", "readMeterState", "sendFights", "sendMobFights", "sendLedger", "sendLoot", "sendVendors", "readGuideStep", "sendLayouts" }) do
    C_Timer.After(wait, function() pcall(frame[name], name == "sendMobFights" or nil) end)
    wait = wait + 0.5
  end
  for i, key in ipairs(frame.journalOrder) do
    if key ~= "lockoutDetail" and key ~= "collections" then frame.journalSoon(key, 15 * math.ceil(i / 2)) end
  end
end

-- Daily gold totals from Journalator, for helpers that cannot match its rows to a character. Its newest store is an
-- open table. Older stores are compressed: each one inside the window is unpacked once, seconds apart and never in
-- combat, and only its daily sums are kept. A single row, item or name is never sent.
-- Do not hook Journalator.AddToLogs. Auctionator's event bus knows it as a sender and rejects a wrapped function.
-- A function, not a block: the file is at Lua's limit of 200 locals.
frame.readJournalator = (function()
  local DAY, WINDOW, MAX_STORE = 86400, 30, 400000
  local RULESETS = { pvp = true, pve = true, rp = true, rppvp = true, hc = true }
  local reading, failed = false, {}
  local unread -- set when the row in hand has an amount that cannot be read. Its money is then unknown, not 0.
  local function number(v)
    if type(v) == "nil" then return 0 end -- an amount that this row does not have
    if type(v) ~= "number" or (issecretvalue and issecretvalue(v)) or v ~= v or v == math.huge or v == -math.huge then unread = true; return 0 end
    return v
  end
  local function main(v) -- the amount the row is about. Without it the row says nothing.
    if type(v) == "nil" then unread = true end
    return number(v)
  end
  local function plain(v) return (v:gsub("[%s'%-]", "")):lower() end
  local function paid(row) return -main(row.money) end
  local function looted(row) return type(row.money) == "number" and number(row.money) or nil end -- a row of items has no money
  -- The kinds and signs of ledger_entry in companion/character_context.py.
  local cash = {
    Questing = function(row) return number(row.rewardMoney) - number(row.requiredMoney) end,
    Looting = looted, LootContainers = looted,
    Vendoring = function(row)
      local count = number(row.count) ~= 0 and number(row.count) or main(row.quantity)
      return main(row.unitPrice) * count * (row.vendorType == "sell" and 1 or -1)
    end,
    Invoices = function(row)
      if row.invoiceType == "seller" then return main(row.value) + number(row.deposit) - number(row.consignment) end
      if row.invoiceType == "buyer" then return -main(row.value) end
    end,
    Posting = function(row) return -main(row.deposit) end,
    Failures = function() return 0 end, -- the deposit was already paid when posted
    Repairing = paid, VendorRepairs = paid, Taxis = paid, Training = paid, TrainingCosts = paid,
    Trades = function(row) return number(row.moneyIn) - number(row.moneyOut) end,
    BasicMailSent = function(row) return -main(row.money) - number(row.sendCost) end,
    BasicMailReceived = function(row) return number(row.money) - number(row.cod) end,
  }

  -- Journalator writes the full name, and the ruleset or the realm group as the realm.
  local function isMine(source, name, surname, group)
    if type(source) ~= "table" or not isPlainString(source.character) or not isPlainString(source.realm) then return false end
    local first, rest = source.character:match("^([^%s%-]+)[%s%-]+(.+)$")
    local realm = plain(source.realm)
    if first then return first == name and plain(rest) == surname and (RULESETS[realm] or realm == group or realm == surname) or false end
    return source.character == name and realm == surname
  end

  local function count(store, first, now, name, surname, group)
    local out, known = { days = {}, unread = {} }, {}
    for kind, rows in pairs(store) do
      local value = cash[kind]
      for _, row in ipairs(value and type(rows) == "table" and rows or {}) do
        local source = row.source
        if source ~= nil and known[source] == nil then known[source] = isMine(source, name, surname, group) end
        local at = number(row.time)
        unread = false
        local copper = source ~= nil and known[source] and at > 0 and at <= now and value(row)
        if copper then
          out.seen = true
          local day = math.floor(at / DAY) -- UTC, like the helper and the server
          if day >= first and unread then out.unread[day] = (out.unread[day] or 0) + 1
          elseif day >= first then
            local sums = out.days[day] or {}
            out.days[day] = sums
            sums[kind] = (sums[kind] or 0) + math.floor(copper + 0.5)
          end
        end
      end
    end
    return out
  end

  -- Totals are kept per store and replaced as a whole, so no row can count twice.
  local function scan(now, unpackOne)
    local journal, times = rawget(_G, "Journalator"), {}
    local logs, archive = journal.State.Logs, journal.State.Archive
    for i, at in ipairs(JOURNALATOR_ARCHIVE_TIMES) do times[i] = at end
    assert(type(logs) == "table" and #times > 0)
    table.sort(times)
    local name, surname = UnitFullName("player")
    if not isPlainString(name) or not isPlainString(surname) or surname == "" then return nil, true end
    surname = plain(surname)
    local group, first = plain(GetRealmName() or ""), math.floor(now / DAY) - WINDOW + 1
    local saved, who = chardb.journalator, characterKey()
    -- A copied character folder brings another character's totals along.
    if type(saved) ~= "table" or saved.owner ~= who or type(saved.stores) ~= "table" then saved = { owner = who, stores = {} } end
    chardb.journalator = saved
    local kept, from, more = {}, nil, false
    for i = #times, 1, -1 do
      local start = times[i]
      local row = saved.stores[start]
      if i == #times then row = count(logs, first, now, name, surname, group)
      elseif not (row and row.done) then
        row = nil
        if not unpackOne then more = unpackOne == nil break end
        if failed[start] then break end
        unpackOne = nil
        local ok, image = pcall(function()
          local data = JOURNALATOR_ARCHIVE.stores.SometimesLocked[journal.Constants.STORE_PREFIX .. start].data
          assert(type(data) == "table" or #data <= MAX_STORE)
          return type(data) == "table" and data or archive:DeArchive(data)
        end)
        if ok then ok, row = pcall(count, image, first, now, name, surname, group) end
        if not ok then failed[start] = true break end
        row.done = true
      end
      kept[start], from = row, start
      if start <= first * DAY then break end
    end
    -- Stores inside the window that this pass did not reach keep what an earlier session read.
    for start, row in pairs(saved.stores) do
      if row.done and start < from and from > first * DAY then kept[start] = row end
    end
    saved.stores = kept

    local days, names, last, missed = {}, {}, first - 1, 0
    for start, row in pairs(kept) do
      for day, n in pairs(start >= from and row.unread or {}) do if day >= first then missed = missed + n end end
      if row.seen then saved.seen = true end
      for day, sums in pairs(start >= from and row.days or {}) do
        if day >= first then
          last = math.max(last, day)
          days[day] = days[day] or {}
          for kind, copper in pairs(sums) do
            days[day][kind], names[kind] = (days[day][kind] or 0) + copper, true
          end
        end
      end
    end
    local payload = { from = math.max(from, first * DAY), recorded = saved.seen or false, unread = missed > 0 and missed or nil }
    if last < first then return payload, more end
    local kinds = {}
    for kind in pairs(names) do kinds[#kinds + 1] = kind end
    table.sort(kinds)
    while not days[first] do first = first + 1 end
    -- One text for all days: ";" starts the next day and "," the next kind. Empty means that nothing was recorded.
    local rows = {}
    for day = first, last do
      local cells = {}
      for i, kind in ipairs(kinds) do cells[i] = days[day] and days[day][kind] and string.format("%.0f", days[day][kind]) or "" end
      rows[#rows + 1] = table.concat(cells, ","):gsub(",+$", "")
    end
    local text = table.concat(rows, ";")
    while #text > 3300 do
      first = first + 1
      text, payload.from = text:match("^[^;]*;(.*)$"), first * DAY
    end
    payload.kinds, payload.first, payload.days = table.concat(kinds, ","), first, text
    return payload, more
  end

  return function(leaving)
    if type(rawget(_G, "Journalator")) ~= "table" or (reading and not leaving) then return end
    reading = true
    local tries = 0
    local function step()
      tries = tries + 1
      local ok, payload, more = pcall(scan, time(), not leaving and not api(InCombatLockdown))
      if ok and more and not leaving and tries < 60 then C_Timer.After(5, step) return end
      reading = false
      if ok and not payload then return end
      local body = ok and json(payload) or "unavailable"
      if lastHash.ledgerDays == body then return end
      lastHash.ledgerDays = body
      supplement(ok and "ledgerDays" or "ledgerDays.unavailable", ok and payload or {}, time(), activeSinks())
    end
    step()
  end
end)()

-- The steps RestedXP Guides shows this player right now: the current one and any sticky ones, never the rest of the
-- guide. RestedXP has no event for a new step, so compare every 15 seconds and send only a change.
frame.readGuideStep = (function()
  local LIMIT = 2600 -- bytes of step text
  local function clean(text)
    if not isPlainString(text) then return end
    text = text:gsub("|T.-|t", ""):gsub("|A.-|a", ""):gsub("|H.-|h(.-)|h", "%1")
      :gsub("|cRXP_%u+_", ""):gsub("|cn[%w_]+:", ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|n", " ")
      :gsub("npc:(.-):%d+", "%1"):gsub("::%d+", ""):gsub("\\n", " "):gsub("[%c|]", " "):gsub("%s+", " ")
    return boundedText(text:match("^%s*(.-)%s*$"), 240)
  end
  local function count(value)
    value = itemNumber(value, 0, 100000)
    return value and value % 1 == 0 and value or nil
  end
  local function read()
    local shown, saved = rawget(_G, "RXPFrame"), rawget(_G, "RXPCData")
    if type(shown) ~= "table" or type(rawget(_G, "RXPGuides")) ~= "table" then return { state = "absent" } end
    local active = shown.activeSteps
    if type(active) ~= "table" then error("unreadable") end
    local steps, size, current = {}, 0, type(saved) == "table" and count(tonumber(saved.currentStep)) or nil
    for _, step in ipairs(active) do
      if #steps == 8 then break end
      if type(step) == "table" and not step.hidewindow and not step.tip and type(step.elements) == "table" then
        local row = { index = count(step.index), sticky = step.sticky and true or nil, lines = {} }
        for _, element in ipairs(step.elements) do
          local text = type(element) == "table" and clean(element.text)
          if text and #row.lines < 12 and size + #text <= LIMIT then
            size = size + #text
            -- RestedXP also marks lines without a checkbox as completed. Those are notes, not finished objectives.
            local done = not element.textOnly and (element.completed or element.skip)
            row.lines[#row.lines + 1] = { text = text, done = done and true or nil }
          end
        end
        if row.lines[1] then steps[#steps + 1] = row end
      end
    end
    local name = type(saved) == "table" and clean(saved.currentGuideName)
    if not name or not steps[1] then return { state = "none" } end
    local _, library = pcall(function() return LibStub("AceAddon-3.0", true):GetAddon("RXPGuides", true).currentGuide end)
    local total = type(library) == "table" and type(library.steps) == "table" and count(#library.steps) or nil
    return { state = "active", guide = name, group = clean(saved.currentGuideGroup), step = current, total = total, steps = steps }
  end
  return function()
    if api(InCombatLockdown) then return end
    local ok, payload = pcall(read)
    local body = ok and json(payload) or "unavailable"
    if lastHash.guideStep == body then return end
    lastHash.guideStep = body
    -- A player who never had RestedXP sends nothing. After it is switched off, one record replaces the last step.
    if ok and payload.state == "absent" and not chardb.guideStep then return end
    chardb.guideStep = not (ok and payload.state == "absent") or nil
    supplement(ok and "guideStep" or "guideStep.unavailable", ok and payload or {}, time(), activeSinks())
  end
end)()

-- The game's own Statistics tab: lifetime counts such as boss kills. It never expires, unlike the combat log.
-- Read at login, after a boss, every half hour and at logout. Rows are {id, value} for everything the
-- tab lists: a number ("--" is zero) or the game's own text, such as gold or a creature type.
frame.readStatistics = function()
  if achievementLocked() then return end
  -- Once more soon after login, in case the client was still loading the counts.
  frame.statisticsDue = time() + (lastHash.statistics and 1800 or 60)
  if type(GetStatistic) ~= "function" or type(GetCategoryNumAchievements) ~= "function" then return end
  local categories = api(GetStatisticsCategoryList)
  if not readableAchievementValue(categories, "table") then return end
  local rows, seen, any = {}, {}, false
  local function read(value)
    if readableAchievementValue(value, "number") then return value end
    if not isPlainString(value) then return end
    if value == "--" then return 0 end
    local number = value:match("^%-?[%d,]+%.?%d*$") and tonumber((value:gsub(",", "")))
    if number then return number end
    value = value:gsub("|A([^|]*)|a", "|T%1|t"):gsub("%s*|T[^|]-[Gg]old[^|]-|t", "g"):gsub("%s*|T[^|]-[Ss]ilver[^|]-|t", "s"):gsub("%s*|T[^|]-[Cc]opper[^|]-|t", "c")
      :gsub("|T.-|t", ""):gsub("|H.-|h(.-)|h", "%1"):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|cn[%w_]+:", "")
      :gsub("|r", ""):gsub("|n", " "):gsub("[%c|]", " "):gsub("%s+", " ")
    return boundedText(value:match("^%s*(.-)%s*$"), 96)
  end
  for _, category in ipairs(categories) do
    local count = achievementNumber(category) and api(GetCategoryNumAchievements, category)
    for i = 1, achievementNumber(count) and math.min(count, 256) or 0 do
      local value, skip, id = api(GetStatistic, category, i)
      -- "skip" marks the ones the game's own tab hides.
      if achievementNumber(id) and id > 0 and not seen[id] and not skip and #rows < 512 then
        seen[id] = true
        value = read(value)
        if value then rows[#rows + 1], any = { id, value }, any or value ~= 0 end
      end
    end
  end
  if not any then return end
  local payload = { rows = rows }
  local body = json(payload)
  if lastHash.statistics == body then return end
  lastHash.statistics = body
  supplement("statistics", payload, time(), activeSinks())
end

-- Small histories in this character's own saved file. A copied folder brings another character's file along, so each one
-- names its owner. The name stays in the file: supplementFields lists what leaves it. The random file number does leave it:
-- another computer or a deleted file counts from zero, and the server must add those counts, not compare them.
function frame.history(key)
  local saved, who = chardb[key], characterKey()
  if type(saved) ~= "table" or saved.owner ~= who or type(saved.rows) ~= "table" or type(saved.since) ~= "number"
    or type(saved.file) ~= "number" then
    saved = { owner = who, file = math.random(1, 2^31 - 1), since = time(), rows = {} }
    chardb[key] = saved
  end
  return saved
end

function frame.sendHistory(key, payload)
  local body = json(payload)
  if lastHash[key] == body then return end
  lastHash[key] = body
  supplement(key, payload, time(), activeSinks())
end

-- How much health each boss had left at a wipe. The newest 40 pulls travel together, so several wipes
-- between two uploads all arrive. Without a pull there is no row, never a zero.
function frame.bossHealth(id, difficulty, units)
  local saved = frame.history("bossHealth")
  local rows = saved.rows
  if id then
    -- A wipe without a row says why in the local log. Nothing else would tell a hidden value from a missing boss list.
    local function missed(reason, index)
      emit("error", { kind = "bossHealth", err = "no_row", id = itemNumber(id, 0, 2^31), reason = reason, unit = index }, true)
    end
    local function state(value)
      if issecretvalue and issecretvalue(value) then return "hidden" end
      return type(value) == "number" and "out of range" or type(value)
    end
    if issecretvalue and issecretvalue(units) then return missed("list hidden") end
    if type(units) ~= "table" then return missed("list " .. type(units)) end
    if not itemNumber(id, 0, 2^31) or not itemNumber(difficulty, -1, 1000) then return missed("encounter " .. state(id) .. ", difficulty " .. state(difficulty)) end
    local row = { time(), id, difficulty }
    for i, unit in ipairs(units) do
      local creature = type(unit) == "table" and itemNumber(unit.creatureID, 0, 2^31)
      local left = creature and itemNumber(unit.remainingHealthPercent, -0.001, 100.001)
      -- One unreadable boss would make the pull look better than it was.
      if not left or i > 8 then
        if i > 8 then return missed("too many bosses", i) end
        if type(unit) ~= "table" then return missed("boss " .. state(unit), i) end
        return missed(creature and "health " .. state(unit.remainingHealthPercent) or "creature " .. state(unit.creatureID), i)
      end
      left = math.floor(left * 10 + 0.5) / 10
      if left == 0 and unit.remainingHealthPercent > 0 then left = 0.1 end
      row[#row + 1], row[#row + 2] = creature, left
    end
    if not row[4] then return missed("empty list") end
    rows[#rows + 1] = table.concat(row, ",")
  end
  while #rows > 40 or #table.concat(rows, ";") > 3000 do table.remove(rows, 1) end
  if rows[1] then frame.sendHistory("bossHealth", { file = saved.file, since = saved.since, rows = table.concat(rows, ";") }) end
end

-- The player's own boss fights, from the game's damage meter. It is asked for the player alone: the calls that list
-- every source are never made, and a source of damage is named only when the game says it is a creature. The numbers
-- are hidden in combat, so they are read after it. The meter is never switched on.
-- A function, not a block: the file is at Lua's limit of 200 locals.
;(function()
  local TOP, KEEP, TRIES, HIDDEN = 12, 10, 6, {}
  local function seen(value)
    if issecretvalue and issecretvalue(value) then error(HIDDEN) end
    return value
  end
  local function whole(value)
    value = itemNumber(seen(value), -1, 2^53)
    return value and math.floor(value + 0.5)
  end
  local function biggest(rows, limit)
    table.sort(rows, function(a, b) if a[2] ~= b[2] then return a[2] > b[2] end return a[1] < b[1] end)
    while #rows > limit do table.remove(rows) end
    return rows
  end

  -- The player's total, with the top spells when extra adds their third and fourth value. Nil without a row of the player.
  -- The running or last combat, or an earlier one by its number.
  local function meter(kind, extra, session)
    local guid = seen(UnitGUID("player"))
    if type(guid) ~= "string" then return end
    local source = seen(session and C_DamageMeter.GetCombatSessionSourceFromID(session, Enum.DamageMeterType[kind], guid)
      or not session and C_DamageMeter.GetCombatSessionSourceFromType(Enum.DamageMeterSessionType.Current, Enum.DamageMeterType[kind], guid))
    if type(source) ~= "table" then return end
    local owner = seen(source.sourceGUID)
    if owner ~= nil and owner ~= guid or seen(source.isLocalPlayer) == false then return end
    local total = whole(source.totalAmount)
    if not total or not extra then return total end
    local spells = {}
    for _, spell in ipairs(seen(source.combatSpells) or {}) do
      local row = { whole(spell.spellID), whole(spell.totalAmount) }
      if row[1] and row[2] then
        row[3], row[4] = extra(spell)
        spells[#spells + 1] = row
      end
    end
    return { total = total, spells = biggest(spells, TOP) }
  end
  local function overkill(spell) return whole(spell.overkillAmount) end
  local function avoidable(spell)
    local from = seen(spell.combatSpellDetails)
    return seen(spell.isAvoidable) == true and 1 or 0,
      type(from) == "table" and seen(from.isMob) == true and boundedText(seen(from.unitName), 40) or nil
  end

  -- The combats that the meter still holds: number, name and length. The list names fights, never a player.
  local function sessions()
    local out = {}
    for _, row in ipairs(frame.open(api(C_DamageMeter and C_DamageMeter.GetAvailableCombatSessions)) or {}) do
      local id = itemNumber(row.sessionID, -1, 2^53)
      if id then out[#out + 1] = { id = id, name = isPlainString(row.name) and row.name or "", secs = itemNumber(row.durationSeconds, -1, 2^31) } end
    end
    return out
  end

  -- "Current" is the newest combat. After a boss it can be what his guards or the next pull began, with nothing of the
  -- boss in it. Then the fight is the combat that was not over at the pull and has his name, or else nearly his length.
  local function sessionOf(fight)
    local best, far
    for _, row in ipairs(sessions()) do
      local before = fight.known[row.id]
      if not fight.taken[row.id] and (before == nil or before == false or row.secs and row.secs > before) then
        local off = row.secs and math.abs(row.secs - fight.secs) or math.huge
        if fight.name and row.name:find(fight.name, 1, true) then off = off - 2^32
        elseif not row.secs or row.secs < fight.secs / 2 or row.secs > fight.secs * 2 + 10 then off = nil end
        if off and (not far or off < far) then best, far = row, off end
      end
    end
    return best
  end

  local used = {}
  local function readMeter(fight)
    local secs, session = whole(C_DamageMeter.GetSessionDurationSeconds(Enum.DamageMeterSessionType.Current)), nil
    local short = (secs or 0) < fight.secs / 2
    if fight.later or short then
      session = sessionOf(fight)
      if fight.later and not session then return nil, "next combat" end
      if session then secs, short = session.secs and whole(session.secs), false end
    end
    local id = session and session.id
    local data = { done = meter("DamageDone", overkill, id), heal = meter("HealingDone", overkill, id), taken = meter("DamageTaken", avoidable, id),
      interrupts = meter("Interrupts", nil, id), dispels = meter("Dispels", nil, id), meterSecs = secs }
    -- A meter that measured nothing also answers 0 for everything. Only a fight that was measured for most of its length
    -- makes a zero a fact.
    local measured = not short and (secs or 0) > 0 and (data.done or data.heal or data.taken)
    for _, key in ipairs({ "done", "heal", "taken" }) do measured = measured or data[key] and data[key].total > 0 end
    if measured and id then used[id] = true end
    return measured and data or nil
  end

  function frame.sendFights()
    local rows, fights = frame.history("ownfights").rows, {}
    -- Sent without a fight and without a readable meter too, so that a missing record means a lost one.
    for i = #rows, 1, -1 do fights[#fights + 1] = rows[i] end
    while #json(fights) > 11000 do table.remove(fights) end
    frame.sendHistory("ownfights", { v = 1, fights = fights, meter = frame.meter })
  end

  -- Whether the game says that its meter can be used, and its Enable Damage Meter box: what was read, not a verdict.
  -- An unreadable value stays out. The numbers can be there while the box reads 0. Sent at login and when it changes.
  function frame.readMeterState()
    if api(InCombatLockdown) then return end
    local usable, why = frame.fetch("C_DamageMeter.IsDamageMeterAvailable")
    local box = frame.fetch("C_CVar.GetCVar|GetCVar", "damageMeterEnabled")
    if not C_DamageMeter then usable, why = false, "no damage meter" end
    if type(usable) ~= "boolean" then return end
    why = not usable and isPlainString(why) and why:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|[nr]", " "):gsub("[%c|]", " ") or nil
    local state = { available = usable and 1 or 0, reason = boundedText(why, 160), setting = box == "1" and 1 or box == "0" and 0 or nil }
    local text = json(state)
    if text == frame.meterText then return end
    frame.meter, frame.meterText = state, text
    frame.sendFights()
  end

  local waiting = {} -- fights that are over and not read yet, oldest first
  local function finish(fight, data, reason)
    for i = #waiting, 1, -1 do if waiting[i] == fight then table.remove(waiting, i) end end
    fight.finished = true
    local row, casts = data or { status = "unavailable", reason = reason }, {}
    for id, count in pairs(fight.casts or {}) do casts[#casts + 1] = { id, count } end
    row.id, row.name, row.diff, row.ok, row.start, row.secs = fight.id, fight.name, fight.diff, fight.ok, fight.start, fight.secs
    row.casts, row.deaths = fight.casts and biggest(casts, 40), fight.deaths
    local rows = frame.history("ownfights").rows
    rows[#rows + 1] = row
    while #rows > KEEP do table.remove(rows, 1) end
    frame.sendFights()
  end

  -- The numbers are hidden in combat. turn ends the timers of an earlier pause.
  local function poll(fight, turn)
    if fight.finished or fight.turn ~= turn then return end
    local usable, why = api(C_DamageMeter and C_DamageMeter.IsDamageMeterAvailable)
    if usable ~= true then return finish(fight, nil, boundedText(why, 80) or "no damage meter") end
    local ok, data, reason = pcall(readMeter, fight)
    if ok then return finish(fight, data, reason or "no data") end
    fight.tries = fight.tries + 1
    if fight.tries >= TRIES then return finish(fight, nil, data == HIDDEN and "hidden" or "unreadable") end
    C_Timer.After(1.5, function() poll(fight, turn) end)
  end
  local function calm(fight)
    if fight.calm then return end
    fight.calm, fight.tries, fight.turn = true, 0, (fight.turn or 0) + 1
    local turn = fight.turn
    C_Timer.After(1, function() poll(fight, turn) end)
  end
  -- The next combat hides the numbers again. With the list of combats they can still be read after it.
  local function interrupted(fight)
    if not (C_DamageMeter and C_DamageMeter.GetAvailableCombatSessions and C_DamageMeter.GetCombatSessionSourceFromID) then
      return finish(fight, nil, "next combat")
    end
    fight.calm, fight.later, fight.turn = nil, true, (fight.turn or 0) + 1
  end

  -- Every other fight, so that two ways to level can be compared. It holds the same numbers of the player alone, the
  -- creature targeted at the start and the mana before and after. A fight that could not be read leaves no row.
  -- A function of its own, since this file is at Lua's limit of 200 locals.
  ;(function()
  local MOBS, GAP, last = 40, 120, {}
  function frame.sendMobFights(force)
    local rows, fights = frame.history("mobfights").rows, {}
    if not rows[1] or not force and (not frame.mobsDirty or time() - (frame.mobsSent or 0) < GAP) then return end
    for i = #rows, 1, -1 do fights[#fights + 1] = rows[i] end
    while #json(fights) > 8000 do table.remove(fights) end
    frame.mobsDirty, frame.mobsSent = nil, time()
    frame.sendHistory("mobfights", { v = 1, fights = fights })
  end
  local function short(sum)
    local spells = {}
    for i = 1, math.min(5, #sum.spells) do spells[i] = { sum.spells[i][1], sum.spells[i][2] } end
    return { total = sum.total, spells = spells }
  end
  local function readMob(mob)
    local done, secs = meter("DamageDone", overkill), itemNumber(seen(C_DamageMeter.GetSessionDurationSeconds(Enum.DamageMeterSessionType.Current)), 0, 7200)
    if not done or done.total <= 0 or not secs or secs < 0.5 then return end
    local casts, taken = {}, meter("DamageTaken")
    for id, count in pairs(mob.casts or {}) do casts[#casts + 1] = { id, count } end
    return { start = mob.start, secs = math.floor(secs * 10 + 0.5) / 10, level = mob.level, foe = mob.foe, foeLevel = mob.foeLevel, group = mob.group,
      done = short(done), taken = taken, heal = meter("HealingDone"), casts = mob.casts and biggest(casts, 8) or nil, mana = mob.mana, manaEnd = mob.manaEnd }
  end
  local function pollMob(mob)
    if frame.mob ~= mob or frame.fight then return end
    if api(C_DamageMeter and C_DamageMeter.IsDamageMeterAvailable) ~= true then frame.mob = nil return end
    local ok, row = pcall(readMob, mob)
    mob.tries = mob.tries + 1
    if not ok and mob.tries < TRIES then C_Timer.After(1, function() pollMob(mob) end) return end
    frame.mob = nil
    if not ok or not row then return end
    local rows = frame.history("mobfights").rows
    rows[#rows + 1] = row
    while #rows > MOBS do table.remove(rows, 1) end
    frame.mobsDirty = true
    frame.sendMobFights()
  end
  local function mana() return itemNumber(frame.fetch("UnitPower", "player", 0), -1, 2^31) end
  function frame.mobEvent(event, id)
    local mob = frame.mob
    if event == "UNIT_SPELLCAST_SUCCEEDED" then
      id = itemNumber(id, 0, 2^31)
      if mob and not mob.over then
        if not id then mob.casts = nil elseif mob.casts then mob.casts[id] = (mob.casts[id] or 0) + 1 end
      else last.id, last.at = id, api(GetTime) end
    elseif event == "ENCOUNTER_START" then frame.mob = nil
    elseif event == "PLAYER_LOGOUT" then frame.sendMobFights(true)
    elseif event == "PLAYER_REGEN_DISABLED" then
      frame.mob = nil
      local _, place = frame.fetch("IsInInstance")
      if frame.fight or place == "pvp" or place == "arena" or not C_DamageMeter then return end
      mob = { start = time(), tries = 0, casts = {}, mana = mana(), level = itemNumber(frame.fetch("UnitLevel", "player"), 1, 1000),
        group = frame.fetch("IsInGroup") and true or nil }
      -- The spell that opened the fight was cast just before the combat began.
      if last.id and last.at and (api(GetTime) or 0) - last.at <= 3 then mob.casts[last.id] = 1 end
      -- Only a creature is named. Players and their pets, whose names players choose, have other kinds of GUID.
      local guid = api(UnitGUID, "target")
      if isPlainString(guid) and (guid:find("^Creature%-") or guid:find("^Vehicle%-")) then
        mob.foe, mob.foeLevel = boundedText(frame.fetch("UnitName", "target"), 40), itemNumber(frame.fetch("UnitLevel", "target"), 1, 1000)
      end
      frame.mob = mob
    elseif event == "PLAYER_REGEN_ENABLED" and mob then
      mob.over, mob.manaEnd = true, mana()
      C_Timer.After(0.5, function() pollMob(mob) end)
    end
  end
  end)()

  function frame.fightEvent(event, id, name, difficulty, success)
    pcall(frame.mobEvent, event, id)
    local fight = frame.fight
    if event == "ENCOUNTER_START" then
      for i = #waiting, 1, -1 do if not waiting[i].later then interrupted(waiting[i]) end end
      id, difficulty = itemNumber(id, 0, 2^31), itemNumber(difficulty, -1, 1000)
      local known = {}
      for _, row in ipairs(sessions()) do known[row.id] = row.secs or false end
      frame.fight = id and { id = id, name = boundedText(name, 80), diff = difficulty, start = time(), casts = {}, deaths = 0, tries = 0,
        known = known, taken = used } or nil
    elseif event == "PLAYER_LOGOUT" then
      while waiting[1] do
        local ok, data = pcall(readMeter, waiting[1])
        finish(waiting[1], ok and data or nil, "logout")
      end
    elseif event == "PLAYER_REGEN_ENABLED" then
      for _, over in ipairs(waiting) do calm(over) end
    elseif event == "PLAYER_REGEN_DISABLED" then
      for i = #waiting, 1, -1 do if waiting[i].calm then interrupted(waiting[i]) end end
    elseif not fight then return
    elseif event == "ENCOUNTER_END" then
      if id ~= fight.id then return end
      fight.ok, fight.secs, frame.fight = success == 1, time() - fight.start, nil
      waiting[#waiting + 1] = fight
      if #waiting > 5 then finish(waiting[1], nil, "next combat") end
      if not api(InCombatLockdown) then calm(fight) end -- the player died before the end
    elseif event == "PLAYER_DEAD" then fight.deaths = fight.deaths + 1
    elseif event == "UNIT_SPELLCAST_SUCCEEDED" and fight.casts then
      -- One hidden cast would make the counts look complete.
      if itemNumber(id, 0, 2^31) then fight.casts[id] = (fight.casts[id] or 0) + 1 else fight.casts = nil end
    end
  end
end)()

-- Time ledger: online time, experience and gold per hour, zone and level, from the 15-second ticker. The tick only adds up
-- numbers. Text is built outside combat, at most every ten minutes. What the client does not tell stays nil, never 0.
frame.goldSources = { "quest", "loot", "vendorIn", "vendorOut", "mailIn", "mailOut", "auction", "net" }
function frame.ledgerNow()
  return itemNumber(api(GetServerTime), 1e9, 1e11) or time()
end

function frame.ledgerGold(source, copper)
  local day, days = math.floor(frame.ledgerNow() / 86400), frame.history("timeLedger")
  days.gold = days.gold or {}
  days = days.gold
  local row = days[#days]
  if not row or row.day ~= day then
    row = nil
    for _, old in ipairs(days) do if old.day == day then row = old end end
    if not row then row = { day = day }; days[#days + 1] = row end
  end
  row[source] = (row[source] or 0) + copper
  row.changes = (row.changes or 0) + 1
end

-- Read at every change, so that a change belongs to the window that is open.
function frame.ledgerMoney(tick)
  local state = frame.ledger
  if not state then return end
  local money, before = itemNumber(api(GetMoney), -1, 2^53), state.money
  if money == 0 and frame.leaving then return end
  if money == 0 and not before then
    -- After login the purse can read 0 before it is loaded. Two ticks in a row confirm that it is empty.
    if tick then state.zeroTicks = (state.zeroTicks or 0) + 1 end
    if (state.zeroTicks or 0) < 2 then return end
  end
  state.money = money
  if not (money and before) or money == before then return end
  local change, window = money - before, frame.moneyWindow
  state.gold = state.gold + change
  frame.ledgerGold("net", change)
  if window == "auction" then frame.ledgerGold(window, change)
  elseif window then frame.ledgerGold(window .. (change > 0 and "In" or "Out"), change) end
end

function frame.ledgerQuest(id, xp, copper)
  local state = frame.ledger
  id, xp, copper = itemNumber(id, 0, 2^31), itemNumber(xp, -1, 2^31), itemNumber(copper, -1, 2^31)
  if not (state and id) then return end
  local saved = frame.history("timeLedger")
  saved.quests = saved.quests or {}
  table.insert(saved.quests, { id = id, at = frame.ledgerNow(), xp = xp, copper = copper })
  while #saved.quests > 40 do table.remove(saved.quests, 1) end
  if copper and copper > 0 then frame.ledgerGold("quest", copper) end
  state.quest, state.questTicks = state.quest + (xp or 0), 0
end

function frame.ledgerTick()
  local clock, at = itemNumber(api(GetTime), -1, 2^53), frame.ledgerNow()
  local level = itemNumber(api(UnitLevel, "player"), 0, 1000)
  if not (clock and level) then return end
  local xp, xpMax = itemNumber(api(UnitXP, "player"), -1, 2^31), itemNumber(api(UnitXPMax, "player"), 0, 2^31)
  if not (xp and xpMax) or level >= 60 then xp, xpMax = nil, nil end
  -- The client returns nil without a rested bonus, so only a readable answer counts.
  local rested
  if type(GetXPExhaustion) == "function" then
    local ok, bonus = pcall(GetXPExhaustion)
    if ok and not api(issecretvalue, bonus) then rested = type(bonus) == "number" and bonus > 0 end
  end
  local state, saved = frame.ledger, frame.history("timeLedger")
  if not state then
    -- Changes while logged out, such as another computer, are not gains of this session.
    if saved.level ~= level then saved.level, saved.levelTime = level, nil end
    frame.ledger = { clock = clock, level = level, xp = xp, xpMax = xpMax, rested = rested, gold = 0, quest = 0, questTicks = 0 }
    frame.ledger.money = itemNumber(api(GetMoney), 0, 2^53)
    frame.ledgerDue = clock + 600
    return
  end
  frame.ledgerMoney(true)
  -- A loading screen or a sleeping computer stops the ticker. That gap is not play time.
  local seconds = math.max(0, math.min(clock - state.clock, 60))
  state.clock = clock
  local rowLevel, before, gained, waiting = state.level, state.level, nil, false
  local patience = (state.waited or 0) >= 2
  if level == before then
    if xp and not state.xp then gained = 0
    elseif xp and xpMax == state.xpMax and xp >= state.xp then gained = xp - state.xp
    elseif xp and patience then gained = 0
    elseif xp then waiting = true end
  elseif level == before + 1 then
    if xp and state.xp and xpMax == state.xpMax and not patience then waiting = true
    elseif state.xp and (xp or level >= 60) then gained = math.max(0, state.xpMax - state.xp + (xp or 0)) end
  end
  if waiting then
    -- The client changes level and experience at slightly different moments. Wait until both fit.
    state.waited = (state.waited or 0) + 1
    level, xp, xpMax, gained = state.level, state.xp, state.xpMax, 0
  else state.waited = nil end
  -- Several levels between two reads: the levels are certain, the experience is not.
  local levelled = level > before and level - before <= 5
  local place = lastPos and (lastPos.instanceID and "i" .. lastPos.instanceID or lastPos.mapID and "m" .. lastPos.mapID) or "?"
  local hour = math.floor(at / 3600)
  -- Time without a readable value gets its own row, so it cannot make another row look slow.
  local key = table.concat({ hour, place, rowLevel, gained and "x" or "", state.money and "g" or "" }, ":")
  local row = saved.rows[#saved.rows]
  if not row or row.key ~= key then
    row = nil
    for _, old in ipairs(saved.rows) do if old.key == key then row = old end end
    if not row then
      row = { key = key, hour = hour, place = place, level = rowLevel, active = 0, xp = gained and 0, rested = gained and rested ~= nil and 0 or nil,
        quest = gained and 0, gold = state.money and 0 or nil }
      saved.rows[#saved.rows + 1] = row
    end
  end
  saved.places = saved.places or {}
  local name = place ~= "?" and boundedText(lastPos.instanceID and lastPos.instance or lastPos.map or lastPos.zone, 40)
  if name then saved.places[place] = name:gsub("[|;,\"\\%c]", " ") end
  local afk = api(UnitIsAFK, "player")
  if api(issecretvalue, afk) or type(afk) ~= "boolean" then afk = nil end
  if afk == nil then row.active = row.active + seconds
  else
    row.afk = (row.afk or 0) + (afk and seconds or 0)
    row.active = row.active + (afk and 0 or seconds)
  end
  if gained then
    row.xp = row.xp + gained
    -- The rested bonus applies to kills, never to quests.
    local quest = math.min(gained, state.quest)
    row.quest, state.quest = row.quest + quest, state.quest - quest
    if row.rested and state.rested ~= nil then row.rested = row.rested + (state.rested and gained - quest or 0) else row.rested = nil end
  end
  -- Experience can arrive a moment after the quest event, not a minute later.
  if not waiting then state.questTicks = state.questTicks + 1 end
  if state.questTicks > 2 then state.quest = 0 end
  if row.gold then row.gold = row.gold + state.gold end
  if not afk or (gained or 0) > 0 or state.gold ~= 0 then state.dirty = true end
  state.gold = 0
  if saved.levelTime then saved.levelTime = saved.levelTime + seconds end
  if levelled then
    saved.levels = saved.levels or {}
    for reached = before + 1, level do
      table.insert(saved.levels, { level = reached, at = at, time = reached == before + 1 and saved.levelTime or nil })
    end
    while #saved.levels > 60 do table.remove(saved.levels, 1) end
    saved.levelTime = 0
  elseif level ~= state.level then saved.levelTime = nil end
  saved.level = level
  state.level, state.xp, state.xpMax, state.rested = level, xp, xpMax, rested
  if state.dirty and clock >= frame.ledgerDue and not api(InCombatLockdown) then frame.sendLedger() end
end

function frame.sendLedger()
  local saved, now = frame.history("timeLedger"), frame.ledgerNow()
  -- A clock that ran ahead leaves rows from the future. They stay in the file but are not sent, because the
  -- clock that is wrong can also be the present one.
  local function past(rows, field, unit)
    local out = {}
    for _, row in ipairs(rows or {}) do if row[field] * unit <= now + 3600 then out[#out + 1] = row end end
    table.sort(out, function(a, b) return a[field] < b[field] end)
    return out
  end
  while #saved.rows > 400 do table.remove(saved.rows, 1) end
  while saved.gold and #saved.gold > 40 do table.remove(saved.gold, 1) end
  for i, row in ipairs(saved.rows) do row.order = row.hour + i / 1000 end
  local sending = past(saved.rows, "order", 3600)
  for _, row in ipairs(saved.rows) do row.order = nil end
  local quests, levels, gold = past(saved.quests, "at", 1), past(saved.levels, "at", 1), past(saved.gold, "day", 86400)
  while #gold > 31 do table.remove(gold, 1) end
  for i = #sending, 1, -1 do
    local row = sending[i]
    if row.active + (row.afk or 0) + (row.xp or 0) == 0 and (row.gold or 0) == 0 then table.remove(sending, i) end
  end
  if not sending[1] then return end
  local payload
  repeat
    local first = sending[1].hour
    local numbers, places, rows = {}, {}, {}
    local function cells(...)
      local out = {}
      for i = 1, select("#", ...) do
        local value = select(i, ...)
        out[i] = value and ("%.0f"):format(value) or ""
      end
      return table.concat(out, ",")
    end
    for _, row in ipairs(sending) do
      if not numbers[row.place] then
        places[#places + 1] = row.place .. " " .. (saved.places and saved.places[row.place] or "")
        numbers[row.place] = #places
      end
      rows[#rows + 1] = cells(row.hour - first, numbers[row.place], row.level, row.active, row.afk, row.xp, row.rested, row.quest, row.gold)
    end
    payload = { file = saved.file, since = math.min(saved.since, first * 3600 + 3599), first = first, rows = table.concat(rows, ";"), places = table.concat(places, ";") }
    local function list(rows, make)
      local out = {}
      for _, row in ipairs(rows) do out[#out + 1] = make(row) end
      return out[1] and table.concat(out, ";") or nil
    end
    payload.quests = list(quests, function(q) return cells(q.id, q.at - first * 3600, q.xp, q.copper) end)
    payload.levels = list(levels, function(l) return cells(l.level, l.at - first * 3600, l.time) end)
    payload.gold = list(gold, function(g)
      local out = { g.day - math.floor(first / 24) }
      for i, source in ipairs(frame.goldSources) do out[i + 1] = g[source] or 0 end
      out[#out + 1] = g.changes or 0
      return cells(unpack(out))
    end)
    local size = 0
    for _, text in pairs(payload) do size = size + (type(text) == "string" and #text or 10) end
    local over = size > 7000 and #sending > 1
    -- Remove a batch at a time: the server already has the old rows.
    if over then for _ = 1, math.max(1, math.floor(#sending / 20)) do table.remove(sending, 1).drop = true end end
  until not over
  local used = {}
  for i = #saved.rows, 1, -1 do if saved.rows[i].drop then table.remove(saved.rows, i) end end
  for _, row in ipairs(saved.rows) do used[row.place] = true end
  for place in pairs(saved.places or {}) do if not used[place] then saved.places[place] = nil end end
  frame.sendHistory("timeLedger", payload)
  if frame.ledger then frame.ledger.dirty, frame.ledgerDue = nil, frame.ledger.clock + 600 end
end

-- Loot by creature: how many of its corpses this player looted, and what was in them. A window counts only when the client
-- names the corpse of every slot. Corpse IDs stay in the saved file, so that a window opened twice counts once.
function frame.castName(id)
  frame.castNames = frame.castNames or {}
  if frame.castNames[id] == nil then
    local info = api(C_Spell and C_Spell.GetSpellInfo, id)
    local name = type(info) == "table" and info.name or api(GetSpellInfo, id)
    frame.castNames[id] = isPlainString(name) and name ~= "" and name or false
  end
  return frame.castNames[id]
end

-- Skinning, herbs and ore from a corpse, and picking a pocket, open the same window as looting.
function frame.gatherCast(id)
  id = itemNumber(id, 0, 2^31)
  local name = id and frame.castName(id)
  if not name then return end
  local kind
  for _, spell in ipairs({ 8613, 2366, 2575 }) do if name == frame.castName(spell) then kind = "gather" end end
  if name == frame.castName(921) then kind = "pocket" end
  frame.gather = kind and { kind = kind, at = api(GetTime) or 0 } or nil
end

function frame.lootWindow(opened)
  local slots = itemNumber(api(GetNumLootItems), 0, 1000)
  if not slots or type(GetLootSourceInfo) ~= "function" then return end
  local saved = frame.history("lootLedger")
  saved.seen = saved.seen or {}
  local known = {}
  for _, guid in ipairs(saved.seen) do known[guid] = true end
  local corpses, order, complete, unnamed = {}, {}, true, false
  for slot = 1, slots do
    local kind = itemNumber(api(GetLootSlotType, slot), -1, 100)
    local link = kind == 1 and api(GetLootSlotLink, slot)
    local item = kind == 1 and isPlainString(link) and itemIDFromLink(link)
    local result = { pcall(GetLootSourceInfo, slot) }
    if not kind or kind == 0 or kind == 1 and not item or not result[1] or result[2] == nil then complete = false end
    if kind ~= 0 and (not result[1] or result[2] == nil) then unnamed = true end
    if result[1] then
      for i = 2, #result, 2 do
        local guid, quantity = result[i], itemNumber(result[i + 1], 0, 1e6)
        local plain = isPlainString(guid)
        local npc = plain and (guid:match("^Creature%-") or guid:match("^Vehicle%-")) and tonumber(guid:match("^%a+%-%d+%-%d+%-%d+%-%d+%-(%d+)%-"))
        if not plain then unnamed = true end
        if not plain or npc and not quantity then complete = false end
        if npc then
          if not corpses[guid] then corpses[guid] = { npc = npc, items = {} }; order[#order + 1] = guid end
          if kind == 2 then corpses[guid].coins = true end
          if item and quantity then corpses[guid].items[item] = (corpses[guid].items[item] or 0) + quantity end
        end
      end
    end
  end
  -- LOOT_READY and LOOT_OPENED belong to one window until it closes or shows another corpse.
  local window = frame.window
  for _, guid in ipairs(order) do if window and not window.corpses[guid] then window = nil end end
  if not window then
    local gather = frame.gather
    -- A cast explains one window only.
    frame.gather = nil
    window = { corpses = corpses, gather = gather and (api(GetTime) or 0) - gather.at <= 3 and gather.kind or nil }
    frame.window = window
  end
  if window.gather then
    -- LOOT_OPENED can find fewer items than LOOT_READY did.
    for guid, corpse in pairs(corpses) do
      for item, quantity in pairs(corpse.items) do window.corpses[guid].items[item] = window.corpses[guid].items[item] or quantity end
    end
    -- A picked pocket explains the next few seconds only: the kill comes after it.
    frame.gathered = { corpses = window.corpses, before = window.gather == "pocket" and (api(GetTime) or 0) + 5 or math.huge }
  end
  if window.gather or window.decided then return end
  -- An item can still be loading at LOOT_READY. LOOT_OPENED follows and decides.
  if not complete and not opened then return end
  window.decided = true
  local gathered = frame.gathered and (api(GetTime) or 0) <= frame.gathered.before and frame.gathered.corpses or {}
  local fresh = {}
  for _, guid in ipairs(order) do
    -- Leather or ore left behind opens again without a cast, and a window can close between its two events.
    local before, leftover = gathered[guid], not corpses[guid].coins
    for item in pairs(corpses[guid].items) do if not (before and before.items[item]) then leftover = false end end
    -- Only a corpse that was counted, or left out below, is done with.
    if not known[guid] and not (before and leftover) then fresh[#fresh + 1] = guid; saved.seen[#saved.seen + 1] = guid end
  end
  while #saved.seen > 200 do table.remove(saved.seen, 1) end
  if not complete then
    if fresh[1] or unnamed and not order[1] then saved.skipped = (saved.skipped or 0) + 1; frame.lootDirty = true end
    return
  end
  for _, guid in ipairs(fresh) do
    local corpse = corpses[guid]
    local row = saved.rows[corpse.npc]
    if not row then
      row = { day = math.floor(frame.ledgerNow() / 86400), corpses = 0, grouped = 0, items = {}, kinds = 0 }
      saved.rows[corpse.npc] = row
    end
    saved.order = (saved.order or 0) + 1
    -- A creature dropped from this file counts from zero when it returns. A later start tells the server. It is a time,
    -- because a crash brings back an older file, and a number from that file would be used twice.
    if not row.start then
      row.start = math.max(frame.ledgerNow(), (saved.lastStart or 0) + 1)
      saved.lastStart = row.start
    end
    row.last, row.corpses = saved.order, row.corpses + 1
    if api(IsInGroup) then row.grouped = row.grouped + 1 end
    for item, quantity in pairs(corpse.items) do
      local drop = row.items[item]
      if not drop and row.kinds < 60 then drop = { 0, 0 }; row.items[item], row.kinds = drop, row.kinds + 1 end
      if drop then drop[1], drop[2] = drop[1] + 1, drop[2] + quantity else row.more = true end
    end
    for _, unit in ipairs({ "target", "mouseover" }) do
      if not row.name and isPlainString(api(UnitGUID, unit)) and api(UnitGUID, unit) == guid then
        local name = boundedText(api(UnitName, unit), 40)
        row.name = name and name:gsub("[|;,\"\\%c]", " ") or nil
      end
    end
    frame.lootDirty = true
  end
end

function frame.sendLoot()
  if type(GetLootSourceInfo) ~= "function" or type(GetNumLootItems) ~= "function" then
    -- Say so once per login. Otherwise the answer would wait for a first corpse for ever.
    if not frame.lootMissing then supplement("lootLedger.unavailable", {}, time(), activeSinks()) end
    frame.lootMissing = true
    return
  end
  local saved = frame.history("lootLedger")
  local order = {}
  for npc in pairs(saved.rows) do order[#order + 1] = npc end
  table.sort(order, function(a, b) return saved.rows[a].last > saved.rows[b].last end)
  while #order > 200 do saved.rows[table.remove(order)] = nil end
  if not order[1] and not saved.skipped then return end
  local rows, names, size = {}, {}, 0
  for _, npc in ipairs(order) do
    local row, items = saved.rows[npc], {}
    for item in pairs(row.items) do items[#items + 1] = item end
    table.sort(items)
    local cells = { npc, row.start, row.day, row.corpses, row.grouped, row.more and 1 or 0 }
    for _, item in ipairs(items) do
      cells[#cells + 1], cells[#cells + 2], cells[#cells + 3] = item, row.items[item][1], row.items[item][2]
    end
    local text, name = table.concat(cells, ","), row.name and npc .. " " .. row.name
    size = size + #text + (name and #name or 0) + 2
    -- The server already has the creatures looted longer ago.
    if size > 6500 then break end
    rows[#rows + 1], names[#names + 1] = text, name
  end
  frame.sendHistory("lootLedger", { file = saved.file, since = saved.since, skipped = saved.skipped or 0, rows = table.concat(rows, ";"),
    names = names[1] and table.concat(names, ";") or nil })
  frame.lootDirty, frame.lootDue = nil, (api(GetTime) or 0) + 600
end

function frame.lootTick()
  frame.lootDue = frame.lootDue or (api(GetTime) or 0) + 600
  if frame.lootDirty and (api(GetTime) or 0) >= frame.lootDue and not api(InCombatLockdown) then frame.sendLoot() end
end

-- What vendors sell, from the vendor window that the player opened. Nothing is bought, clicked or turned, and the
-- window's filter stays as it is. One line per slot: item, stack, price, stock, flags, then kind, ID and amount of each
-- other cost (kind 1 is a currency, 2 an item). An empty cell is a stack of 1, an unknown price, an unlimited stock or
-- no flag. Flags: 1 not usable by this character, 2 not for sale to it, 4 not fully read, 8 the slot sells a currency.
function frame.vendorSlot(slot)
  local info
  if C_MerchantFrame and C_MerchantFrame.GetItemInfo then info = C_MerchantFrame.GetItemInfo(slot)
  elseif GetMerchantItemInfo then
    local name, _, price, stack, stock, purchasable, usable, extended, currency = GetMerchantItemInfo(slot)
    info = { name = name, price = price, stackCount = stack, numAvailable = stock, isPurchasable = purchasable, isUsable = usable,
      hasExtendedCost = extended, currencyID = currency }
  end
  if type(info) ~= "table" then return end
  local function flag(value)
    if not api(issecretvalue, value) and type(value) == "boolean" then return value end
  end
  local link = api(GetMerchantItemLink, slot)
  local id, flags = itemNumber(api(GetMerchantItemID, slot), 0, 2^31) or isPlainString(link) and itemIDFromLink(link) or nil, 0
  if not id then id, flags = itemNumber(info.currencyID, 0, 2^31), 8 end
  if not id then return end
  local name = boundedText(info.name, 60)
  local price, stack, stock = itemNumber(info.price, -1, 2^53), itemNumber(info.stackCount, 0, 1e6), itemNumber(info.numAvailable, -2, 1e9)
  -- Only the loaded item knows whether the character can use it.
  if name and flag(info.isUsable) == false then flags = flags + 1 end
  if name and flag(info.isPurchasable) == false then flags = flags + 2 end
  local extended, costs, found = flag(info.hasExtendedCost), {}, 0
  local unread = not (name and price and stack and stock) or extended == nil and info.hasExtendedCost ~= nil
  if extended then
    local count = itemNumber(api(GetMerchantItemCostInfo, slot), 0, 20)
    for i = 1, math.max(count or 0, 3) do
      local _, amount, cost = api(GetMerchantItemCostItem, slot, i)
      amount = itemNumber(amount, 0, 2^31)
      local kind, costID = (isPlainString(cost) and cost or ""):match("|H(%a+):(%d+)")
      kind = kind == "currency" and 1 or kind == "item" and 2
      if kind and amount then
        found = found + 1
        costs[#costs + 1], costs[#costs + 2], costs[#costs + 3] = kind, tonumber(costID), amount
      end
    end
    unread = unread or found ~= count
  end
  if unread then flags = flags + 4 end
  local cells = { id, stack and stack > 1 and stack or "", price and ("%.0f"):format(price) or "", stock and stock >= 0 and stock or "", flags > 0 and flags or "" }
  for _, value in ipairs(costs) do cells[#cells + 1] = value end
  local special = costs[1] ~= nil or flags < 8 and select(6, api(C_Item and C_Item.GetItemInfoInstant or GetItemInfoInstant, id)) == 9
  return (table.concat(cells, ","):gsub(",+$", "")), special and name and id .. " " .. name:gsub('[|;,"\\%c]', " ") or nil, not unread, special
end

-- The window can show only what fits a class. Without "All" the list may be shorter than what the vendor sells.
function frame.vendorFiltered()
  if type(GetMerchantFilter) ~= "function" then return false end
  local rule = Enum and Enum.GameRule and Enum.GameRule.MerchantFilterDisabled
  if rule and api(C_GameRules and C_GameRules.IsGameRuleActive, rule) == true then return false end
  local filter = itemNumber(api(GetMerchantFilter), -1, 1000)
  return not filter or filter ~= LE_LOOT_FILTER_ALL
end

function frame.vendorSoon(delay)
  local visit = frame.vendor
  if not visit or visit.queued then return end
  visit.queued = true
  C_Timer.After(delay, function()
    if frame.vendor ~= visit then return end
    visit.queued = nil
    pcall(frame.readVendor, visit)
  end)
end

function frame.vendorOpened()
  local guid = api(UnitGUID, "npc")
  guid = isPlainString(guid) and guid or ""
  local npc = (guid:find("^Creature%-") or guid:find("^Vehicle%-")) and tonumber(guid:match("^%a+%-%d+%-%d+%-%d+%-%d+%-(%d+)%-"))
  if not npc then
    local saved = frame.history("vendors")
    saved.skipped, frame.vendorDirty = (saved.skipped or 0) + 1, true
    return
  end
  local ok, pos = pcall(collectPos)
  pos = ok and type(pos) == "table" and pos or {}
  local function text(value) value = boundedText(value, 40); return value and value:gsub('[|;,"\\%c]', " ") or "" end
  local function tenths(value) return value and math.floor(value * 10 + 0.5) or -1 end
  frame.vendor = { tries = 0, loading = true, npc = npc, name = text(api(UnitName, "npc")), zone = text(pos.zone or pos.instance or pos.map),
    map = pos.mapID or 0, x = tenths(pos.x), y = tenths(pos.y) }
  if not frame.vendorHooked and type(hooksecurefunc) == "function" then
    frame.vendorHooked = true
    for _, name in ipairs({ "SetMerchantFilter", "ResetSetMerchantFilter" }) do
      if type(_G[name]) == "function" then pcall(hooksecurefunc, name, function() frame.vendorSoon(0.2) end) end
    end
  end
  frame.vendorSoon(0.2)
end

function frame.readVendor(visit)
  local total = itemNumber(api(GetMerchantNumItems), -1, 1e4)
  local filtered = frame.vendorFiltered()
  local cells, names, loaded, missing, special, size, nameSize = {}, {}, true, 0, false, 0, 0
  for slot = 1, total or 0 do
    local ok, cell, name, ready, costly = pcall(frame.vendorSlot, slot)
    if ok and cell and size + #cell < 5000 then
      cells[#cells + 1], size = cell, size + #cell + 1
      special = special or costly
      if name and nameSize + #name < 1500 then names[#names + 1], nameSize = name, nameSize + #name + 1 end
    else missing = missing + 1 end
    loaded = loaded and ok and ready
  end
  visit.tries = visit.tries + 1
  -- The client loads the items after it opens the window.
  visit.loading = (not loaded or not cells[1]) and visit.tries < 12
  if visit.loading then frame.vendorSoon(visit.tries < 4 and 0.3 or 1) end
  if not cells[1] then return end
  local saved, now = frame.history("vendors"), time()
  local row = saved.rows[visit.npc] or {}
  saved.rows[visit.npc] = row
  for _, key in ipairs({ "npc", "name", "zone", "map", "x", "y" }) do row[key] = visit[key] end
  row.special = special or row.special
  -- A list that may be incomplete is kept beside the last full one and never replaces it.
  local state = missing > 0 and 2 or filtered and 1 or 0
  local kind = state == 0 and "full" or "part"
  local list = { at = now, state = state, total = total, cells = table.concat(cells, ";"), names = table.concat(names, ";"), unsent = true }
  local old = row[kind]
  -- An earlier visit read this list in full detail. Wait for the same detail before replacing it.
  if visit.loading and old and missing > 0 == (old.state == 2) then return end
  if old and old.state == state and old.total == total and old.cells == list.cells and old.names == list.names then
    old.at = now
  else row[kind], frame.vendorDirty = list, true end
  -- The complete list is the newest again. Its new date has to arrive, or the partial one would still look newer.
  if kind == "full" and row.part then row.part, row.full.unsent, frame.vendorDirty = nil, true, true end
  local order = {}
  for _, other in pairs(saved.rows) do order[#order + 1] = other end
  local function rank(other) return (other == row and 2 or other.special and 1 or 0) * 1e12 + math.max(other.full and other.full.at or 0, other.part and other.part.at or 0) end
  table.sort(order, function(a, b) return rank(a) > rank(b) end)
  for i = 61, #order do
    saved.gone = saved.gone or {}
    table.insert(saved.gone, order[i].npc)
    if #saved.gone > 100 then table.remove(saved.gone, 1) end
    saved.rows[order[i].npc] = nil
  end
end

-- Lists that were never sent go first, then vendors with recipes or other costs, then the newest. The record names every
-- vendor it has no room for.
function frame.sendVendors(leaving)
  local now = time()
  if not frame.vendorDirty then return end
  if not leaving then
    if api(InCombatLockdown) or frame.vendor and frame.vendor.loading then return end
    if frame.vendorSent and now >= frame.vendorSent and now - frame.vendorSent < 300 then return end
  end
  local saved, lists = frame.history("vendors"), {}
  for _, row in pairs(saved.rows) do
    for _, kind in ipairs({ "full", "part" }) do if row[kind] then lists[#lists + 1] = { row = row, list = row[kind] } end end
  end
  if not lists[1] and not saved.skipped then return end
  local function rank(entry) return (entry.list.unsent and 2 or 0) * 1e12 + (entry.row.special and 1 or 0) * 1e12 + entry.list.at end
  table.sort(lists, function(a, b) return rank(a) > rank(b) end)
  local rows, more, waiting, size, left = {}, {}, false, 0, {}
  for _, entry in ipairs(lists) do
    local row, list = entry.row, entry.list
    local body = { row.npc, list.at, list.state, list.total, row.special and 1 or 0, row.map, row.x, row.y, row.name, row.zone, list.cells, list.names }
    local bytes = #json(body) + 20
    if size + bytes <= 6800 then
      rows[#rows + 1], size = body, size + bytes
      list.unsent = nil
    else
      waiting = waiting or list.unsent
      if not left[row.npc] and #more < 100 then left[row.npc], more[#more + 1] = true, row.npc end
    end
  end
  for i = #(saved.gone or {}), 1, -1 do
    local npc = saved.gone[i]
    if not saved.rows[npc] and #more < 100 then more[#more + 1] = npc end
  end
  frame.sendHistory("vendors", { file = saved.file, since = saved.since, skipped = saved.skipped or 0, rows = rows, more = more[1] and more or nil })
  frame.vendorSent, frame.vendorDirty = now, waiting or nil
end

-- Gear in the auction list that the player's own scan downloaded, with the stats the game gives for each random suffix.
-- Nothing is scanned, searched or bought here, and no seller or bidder is read. One row per item and suffix:
-- ID, suffix ID, lowest price, units, item level, required level, equip place, class, subclass, 1 when the tooltip was
-- read, then "stat:amount ..." and effect lines as "text" or "text=number". Stats and texts are numbers in the record's
-- own lists. Rows of worn and carried gear start with the inventory slot, "b" (bags) or "k" (bank).
frame.gearPlaces = { HEAD = "HEAD", NECK = "NECK", SHOULDER = "SHOULDER", CLOAK = "CLOAK", CHEST = "CHEST", ROBE = "CHEST", WAIST = "WAIST",
  LEGS = "LEGS", FEET = "FEET", WRIST = "WRIST", HAND = "HAND", FINGER = "FINGER", TRINKET = "TRINKET", WEAPON = "WEAPON",
  WEAPONMAINHAND = "WEAPONMAINHAND", WEAPONOFFHAND = "WEAPONOFFHAND", ["2HWEAPON"] = "2HWEAPON", HOLDABLE = "HOLDABLE", SHIELD = "SHIELD",
  RANGED = "RANGED", RANGEDRIGHT = "RANGED", THROWN = "RANGED", RELIC = "RELIC" }

-- Equip place, class and subclass from the client's static item data. False for anything that is not weapon or armor.
function frame.gearKind(item)
  local _, _, _, loc, _, class, sub = api(C_Item and C_Item.GetItemInfoInstant or GetItemInfoInstant, item)
  local place = isPlainString(loc) and frame.gearPlaces[loc:gsub("^INVTYPE_", "")]
  if not place or class ~= 2 and class ~= 4 then return false end
  return { place = place, class = class, sub = itemNumber(sub, -1, 100) or 0 }
end

-- The parts of a link that change the item's stats: ID, suffix, the suffix strength of a negative suffix, and bonus IDs.
function frame.gearKey(link)
  local fields = {}
  for field in ((link:match("item:([%d:%-]+)") or "") .. ":"):gmatch("([^:]*):") do fields[#fields + 1] = field end
  local suffix = tonumber(fields[7]) or 0
  local key = { fields[1] or "", suffix, suffix < 0 and (tonumber(fields[8]) or 0) % 65536 or 0 }
  for i = 14, 13 + math.min(tonumber(fields[13]) or 0, 12) do key[#key + 1] = fields[i] or "" end
  return table.concat(key, ":"), suffix
end

function frame.gearAdd(gear, key, new)
  local row = gear.byKey[key]
  if row then row.price, row.count = math.min(row.price, new.price), row.count + new.count; return row end
  gear.byKey[key], gear.list[#gear.list + 1] = new, new
  return new
end

-- One listing of the scan that is being read. The caller already has its price, so this adds a link read for gear only.
function frame.gearSeen(scan, id, count, price, usable, index, itemKey)
  local gear = scan.gear
  if not gear then gear = { kinds = {}, byKey = {}, list = {}, late = {} }; scan.gear = gear end
  local kind = gear.kinds[id]
  if kind == nil then kind = frame.gearKind(id); gear.kinds[id] = kind end
  if not kind or not api(issecretvalue, usable) and usable == false then return end
  local link, key = nil, nil
  if itemKey then
    key = table.concat({ id, itemNumber(itemKey.itemLevel, 0, 1e4) or 0, itemNumber(itemKey.itemSuffix, -2^31, 2^31) or 0 }, ":")
  else
    link = api(C_AuctionHouse.GetReplicateItemLink, index)
    -- A row can have its price before the client has loaded the item and its link.
    if not isPlainString(link) then gear.late[#gear.late + 1] = { id = id, count = count, price = price, index = index }; return end
    key = frame.gearKey(link)
  end
  local row = frame.gearAdd(gear, key, { id = id, link = link, price = price, count = count, kind = kind })
  if itemKey then row.level, row.suffix = itemNumber(itemKey.itemLevel, 0, 1e4) or 0, itemNumber(itemKey.itemSuffix, -2^31, 2^31) or 0 end
end

-- Fills in one row: "wait" while the client loads the item, false when this character cannot wear it, true when read.
-- The tooltip is the authority, because the stats function can leave out a suffix or the school of spell damage.
function frame.readGear(row, level, own)
  local link, data = row.link, nil
  if link then
    -- Compare items, not enchants.
    link = link:gsub("(item:%d+):%d*", "%1:", 1)
    -- A tooltip costs far more than these two answers, and a large house has thousands of rows that need none.
    local loaded, _, _, _, required = api(ItemInfo, link)
    if not isPlainString(loaded) then return "wait" end
    if not own and (itemNumber(required, -1, 1000) or 0) > level then return false end
    data = api(C_TooltipInfo and C_TooltipInfo.GetHyperlink, link)
  else
    data = api(C_TooltipInfo and C_TooltipInfo.GetItemKey, row.id, row.level, row.suffix)
    link = type(data) == "table" and isPlainString(data.hyperlink) and data.hyperlink or nil
    -- A plain item link would show a suffix item without its suffix.
    if not link and row.suffix ~= 0 and type(data) ~= "table" then return "wait" end
  end
  local name, _, _, baseLevel, needs = api(ItemInfo, link or row.id)
  if not isPlainString(name) then return "wait" end
  needs = itemNumber(needs, -1, 1000) or 0
  if needs > level and not own then return false end
  local stats, keys = frame.itemStats(link or "item:" .. row.id)
  local labels, sums, texts, lines = {}, {}, {}, type(data) == "table" and type(data.lines) == "table" and data.lines or nil
  for _, stat in ipairs({ "STRENGTH", "AGILITY", "STAMINA", "INTELLECT", "SPIRIT", "SPELL_POWER" }) do keys[stat:lower()] = keys[stat:lower()] or "ITEM_MOD_" .. stat .. "_SHORT" end
  for number, stat in pairs(RESISTANCE_STATS) do keys[stat] = keys[stat] or "RESISTANCE" .. number .. "_NAME" end
  for stat, key in pairs(keys) do if isPlainString(_G[key]) then labels[_G[key]] = stat end end
  local types = Enum and Enum.TooltipDataLineType or {}
  for i, line in ipairs(lines or {}) do
    local kind, text = line.type, isPlainString(line.leftText) and line.leftText:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "") or ""
    if i == 1 and text ~= "" and not (row.link and row.link:find("|h[", 1, true)) then row.name = text end
    local function is(name) return kind ~= nil and kind == types[name] end
    if is("EquipSlot") and (line.isValidInvSlot == false or line.isValidItemType == false) then return false end
    if is("UsageRequirement") then
      -- Red means not met. The level has its own check above.
      local color, level = type(line.leftColor) == "table" and line.leftColor or {}, Enum.TooltipDataUsageRequirementType
      if (itemNumber(color.r, -1, 2) or 0) > 0.9 and (itemNumber(color.g, -1, 2) or 1) < 0.3
        and not (level and line.requirementType == level.Level) then return false end
    end
    local amount, label = text:match("^%+(%d+)%s*(.-)%s*$")
    local stat = amount and labels[label]
    local function starts(global) return isPlainString(_G[global]) and text:sub(1, #_G[global]) == _G[global] end
    if is("ItemEnchantmentPermanent") then text = ""
    elseif stat then sums[stat] = (sums[stat] or 0) + tonumber(amount)
    elseif amount or is("ItemSpellTriggerOnEquip") or is("ItemSpellTriggerOnUse") or is("ItemSpellTriggerOnProc")
      or starts("ITEM_SPELL_TRIGGER_ONEQUIP") or starts("ITEM_SPELL_TRIGGER_ONUSE") or starts("ITEM_SPELL_TRIGGER_ONPROC") then
      -- A line that only repeats a value of the stats function in the client's own wording says nothing new.
      -- Spell lines always stay: they name the school.
      local repeated = false
      for name, value in pairs(stats) do
        local format = keys[name] and _G[keys[name]:gsub("_SHORT$", "")]
        if isPlainString(format) and format:find("%%[ds]") and not name:find("^spell_") then
          local sentence = format:gsub("%%c", ""):gsub("%%[ds]", (tostring(value):gsub("%%", "%%%%")))
          if text:find((sentence:gsub("%%%%", "%%")), 1, true) then repeated = true end
        end
      end
      if not repeated then
        local short = boundedText(text, 220)
        texts[#texts + 1] = { text = short ~= text and short .. "..." or text, grows = amount ~= nil or is("ItemSpellTriggerOnEquip") or starts("ITEM_SPELL_TRIGGER_ONEQUIP") }
      end
    end
  end
  for stat, sum in pairs(sums) do stats[stat] = math.max(stats[stat] or 0, sum) end
  row.compare = {}
  for stat, value in pairs(stats) do row.compare[stat] = value end
  for _, effect in ipairs(texts) do
    -- "Up to 14" and "up to 27" of one effect share a text. The number stays with the row.
    -- The full stop of the sentence is not part of the number.
    local pattern = effect.text:find("%d%.%d") and "%d+%.%d+" or "%d+"
    local short, times = effect.text:gsub(pattern, "#")
    if times == 1 and not short:find("%d") and not effect.text:find("#", 1, true) then
      effect.number, effect.text = effect.text:match(pattern), short
    end
    if effect.grows and effect.number then row.compare["=" .. effect.text] = (row.compare["=" .. effect.text] or 0) + tonumber(effect.number)
    else row.compare["=" .. effect.text .. (effect.number or "")] = 1 end
  end
  row.name = row.link and boundedText(row.link:match("|h%[(.-)%]|h"), 100) or boundedText(row.name, 100) or name
  row.stats, row.texts, row.known, row.needs = stats, texts, lines ~= nil, needs
  row.itemLevel = itemNumber((api(DetailedItemLevel, link or row.id)), 0, 10000) or itemNumber(baseLevel, 0, 10000) or 0
  if link then row.suffix = select(2, frame.gearKey(link)) end
  row.suffix = row.suffix or 0
  row.group = row.kind.class == 2 and row.kind.place .. row.kind.sub or row.kind.place
  return true
end

-- Whether a gives at least everything b gives. An unread effect could be the difference.
function frame.gearCovers(a, b)
  if not b.known then return false end
  for stat, value in pairs(b.compare) do if (a.compare[stat] or 0) < value then return false end end
  return true
end

-- Worn gear first, then what the hands can hold, then the rest of the bags and the bank.
function frame.gearOwn()
  local rows, hands, others, seen = {}, {}, {}, {}
  local function add(where, link)
    local id = isPlainString(link) and #link <= 512 and itemIDFromLink(link)
    local kind = id and frame.gearKind(id)
    local key = kind and where .. " " .. frame.gearKey(link)
    if not key or seen[key] then return end
    seen[key] = true
    local list = where ~= "b" and where ~= "k" and rows or (kind.class == 2 or kind.place == "HOLDABLE" or kind.place == "SHIELD") and hands or others
    list[#list + 1] = { id = id, link = link, kind = kind, where = where }
  end
  for slot = 1, 18 do if slot ~= 4 then add(slot, api(GetInventoryItemLink, "player", slot)) end end
  for _, bag in ipairs((containerLists())) do
    for slot = 1, api(containerSlots, bag) or 0 do add("b", (select(3, api(containerItem, bag, slot)))) end
  end
  for _, link in ipairs(type(chardb.bankGear) == "table" and chardb.bankGear or {}) do add("k", link) end
  for _, list in ipairs({ hands, others }) do for _, row in ipairs(list) do if #rows < 80 then rows[#rows + 1] = row end end end
  return rows
end

-- A listing that another one matches in everything for no more gold is left out, and so is one that worn gear matches.
-- Two rings, trinkets or one-handed weapons can be worn, so there two better ones are needed. Weapons and off-hand items are
-- never measured against worn gear: a one-hander weaker than the worn staff can win together with an off-hand item.
function frame.gearBeaten(job, row)
  local place, better = row.kind.place, 0
  local pair = place == "FINGER" or place == "TRINKET" or place == "WEAPON"
  for _, other in ipairs(job.groups[row.group]) do
    if other ~= row and other.price <= row.price and frame.gearCovers(other, row)
      and (other.price < row.price or other.order < row.order or not frame.gearCovers(row, other)) then
      better = better + 1
      if better >= (pair and 2 or 1) then return true end
    end
  end
  if row.kind.class == 2 and place ~= "RANGED" or place == "HOLDABLE" or place == "SHIELD" then return false end
  better = 0
  for _, worn in ipairs(job.own) do
    if type(worn.where) == "number" and worn.read and worn.kind.place == place and frame.gearCovers(worn, row) then better = better + 1 end
  end
  return better >= (pair and 2 or 1)
end

function frame.gearRecord(job)
  local statIDs, statNames, textIDs, texts, size = {}, {}, {}, {}, 0
  local function index(ids, list, value)
    if not ids[value] then list[#list + 1] = value; ids[value] = #list; size = size + #json(value) + 1 end
    return ids[value]
  end
  local function cell(row)
    local amounts, effects = {}, {}
    for stat in pairs(row.stats) do amounts[#amounts + 1] = stat end
    table.sort(amounts)
    for i, stat in ipairs(amounts) do amounts[i] = index(statIDs, statNames, stat) .. ":" .. frame.number(row.stats[stat], 1) end
    for i, effect in ipairs(row.texts) do effects[i] = index(textIDs, texts, effect.text) .. (effect.number and "=" .. effect.number or "") end
    return table.concat({ row.id, row.suffix, row.price and ("%.0f"):format(math.max(1, row.price)) or "", row.count or "", row.itemLevel, row.needs,
      row.kind.place, row.kind.class, row.kind.sub, row.known and 1 or 0, table.concat(amounts, " "), table.concat(effects, " ") }, ",")
  end
  local rows, names, own, ownNames, more, groups, order = {}, {}, {}, {}, 0, {}, {}
  local function put(row, list, labels, prefix, limit)
    if size > limit then return false end
    local text, name = prefix .. cell(row), row.name:gsub('[|;"\\%c]', " ")
    list[#list + 1], labels[#labels + 1], size = text, name, size + #text + #name + 2
    return true
  end
  for _, row in ipairs(job.own) do if row.read then put(row, own, ownNames, row.where .. ",", 4000) end end
  for _, row in ipairs(job.kept) do
    if not groups[row.group] then groups[row.group] = {}; order[#order + 1] = row.group end
    table.insert(groups[row.group], row)
  end
  table.sort(order)
  for _, group in ipairs(order) do
    table.sort(groups[group], function(a, b)
      if a.itemLevel ~= b.itemLevel then return a.itemLevel > b.itemLevel end
      if a.price ~= b.price then return a.price < b.price end
      return a.order < b.order
    end)
  end
  -- Every kind of item gets its turn, so a full record never drops a whole kind.
  local turn, found = 1, true
  while found do
    found = false
    for _, group in ipairs(order) do
      local row = groups[group][turn]
      if row then
        found = true
        if not put(row, rows, names, "", 12000) then more = more + 1 end
      end
    end
    turn = turn + 1
  end
  local why, load = {}, job.load
  for code, count in pairs(job.why) do why[#why + 1] = code .. ":" .. count end
  table.sort(why)
  return { v = 1, why = why[1] and table.concat(why, ",") or nil,
    load = load.ids > 0 and table.concat({ load.ids, load.asks, load.lost, math.floor(frame.gearClock(job)) }, ",") or nil,
    at = job.at, quick = job.quick and 1 or nil, part = job.part, level = job.level, seen = job.seen, beaten = job.beaten, more = more, unread = job.unread,
    stats = table.concat(statNames, ","), texts = texts, rows = table.concat(rows, ";"), names = table.concat(names, ";"),
    own = table.concat(own, ";"), ownNames = table.concat(ownNames, ";") }
end

-- How far reading the gear of a scan got, as codes: reading, paused (a fight of 30 seconds or more), left (logout or
-- /reload), lost (the list went away first), failed, done. The saved file keeps it with the listings that are not read
-- yet, so the next login goes on with the same scan. Only "left" keeps listings.
function frame.gearTell(job, state, reason, rows)
  local saved = frame.history("gearReading")
  saved.at, saved.state, saved.reason, saved.part, saved.rows = job.at, state ~= "done" and state or nil, reason, job.part, rows or {}
  frame.sendHistory("gearReading", { at = job.at, state = state, reason = reason, part = job.part, kept = saved.rows[1] and 1 or nil })
end

-- The next login takes the scan up again. The game has the reason: a /reload is not a login. No auction query is made.
function frame.gearResume(reloading)
  local saved = frame.history("gearReading")
  if not saved.state or frame.gearJob then return end
  if time() - (saved.at or 0) >= 86400 then saved.rows, saved.state = {}, nil; return end
  if saved.state == "left" and saved.rows[1] then
    frame.gearRun(frame.gearStart, { at = saved.at, part = saved.part, lost = saved.lost, saved = saved.rows,
      resumed = reloading == true and "reload" or "logout" }, "faction", saved.quick)
  else -- a helper that starts later gets it too
    frame.gearTell(saved, saved.state, saved.reason)
  end
end

-- Loading the items that the client does not have yet. It asks for the items' own data only, which is not an auction
-- query. The client does not say how many requests it takes, so few are open at once, fewer when most stay without an
-- answer, and each item is asked for up to four times.

-- Seconds of work on this scan, without the time in combat. A clock that stands still counts the waits instead.
function frame.gearClock(job)
  return math.max(job.idle * 0.25, (api(GetTime) or 0) - job.began)
end

-- Only looks. The function that reads an item can also make the client ask for it.
function frame.gearLoaded(id)
  if C_Item and C_Item.IsItemDataCachedByID then return api(C_Item.IsItemDataCachedByID, id) == true end
  return isPlainString((api(ItemInfo, id)))
end

function frame.gearMissed(job, row, code)
  if row.where then return end
  job.unread, job.why[code] = job.unread + 1, (job.why[code] or 0) + 1
end

function frame.gearWait(job, row, now)
  if now then return frame.gearMissed(job, row, "left") end
  local load, id = job.load, row.id
  if not load.rows[id] then
    load.rows[id], load.order[#load.order + 1], load.count = {}, id, load.count + 1
    if not load.tries[id] then load.tries[id], load.ids = 0, load.ids + 1 end
  end
  table.insert(load.rows[id], row)
end

-- Takes the rows of one item off the list: to be read, or counted with the reason.
function frame.gearFree(job, id, code)
  local load = job.load
  for _, row in ipairs(load.rows[id]) do
    if not code then job.queue[#job.queue + 1] = row
    else
      frame.gearMissed(job, row, code ~= "tried" and code or row.err and "error" or load.refused[id] and "refused"
        or not frame.gearLoaded(id) and "silent" or row.index and "nolink" or "info")
    end
  end
  if load.open[id] then load.open[id], load.opened = nil, load.opened - 1 end
  load.rows[id], load.count = nil, load.count - 1
end

-- The client's answer to a request, from any addon.
function frame.gearHeard(id, success)
  local load = frame.gearJob and frame.gearJob.load
  if load and load.open[id] and type(success) == "boolean" then load.heard[id] = success end
end

-- The end of the waiting: what has loaded by now is still read. At most 500 items a frame, except at logout.
function frame.gearGive(job, code)
  local ids = {}
  for id in pairs(job.load.rows) do
    ids[#ids + 1] = id
    if #ids >= 500 and code ~= "left" then break end
  end
  for _, id in ipairs(ids) do frame.gearFree(job, id, not (frame.gearLoaded(id) and job.load.tries[id] < 4) and code or nil) end
end

-- Four times a second: takes what has loaded, then fills up the open requests.
function frame.gearLoad(job, t)
  local load, done, silent = job.load, {}, {}
  load.at = t
  for id, asked in pairs(load.open) do
    local age, heard = t - asked, load.heard[id]
    if (heard or frame.gearLoaded(id)) and (load.tries[id] == 1 or age >= 1) then done[#done + 1] = id
    elseif age >= 4 or heard == false and age >= 1 then
      -- The two functions of the client can disagree.
      local list = heard == nil and isPlainString((api(ItemInfo, id))) and done or silent
      list[#list + 1] = id
    end
  end
  for _, id in ipairs(done) do frame.gearFree(job, id) end
  for _, id in ipairs(silent) do
    load.open[id], load.opened, load.order[#load.order + 1] = nil, load.opened - 1, id
    if load.heard[id] == false then load.refused[id] = true else load.lost, load.bad = load.lost + 1, load.bad + 1 end
  end
  load.good = load.good + #done
  if load.bad > 0 then
    if load.bad > load.good and load.most > 25 then
      -- Too many were open. That is not the fault of these items, so this round does not count against them.
      for _, id in ipairs(silent) do load.tries[id] = load.tries[id] - 1 end
      load.most, load.slow = math.max(25, math.floor(load.most / 2)), true
    end
    load.good, load.bad = 0, 0
  elseif load.opened + #done >= load.most then load.most = math.min(200, load.most + (load.slow and math.min(1, #done) or #done)) end
  local asks = 0
  while asks < 50 and load.opened < load.most do
    local id = load.order[load.next]
    if not id then break end
    load.next = load.next + 1
    if load.tries[id] >= 4 then frame.gearFree(job, id, "tried")
    else
      asks, load.asks, load.tries[id], load.opened = asks + 1, load.asks + 1, load.tries[id] + 1, load.opened + 1
      load.open[id], load.heard[id], load.refused[id] = t, nil, nil
      api(C_Item and C_Item.RequestLoadItemDataByID, id)
    end
  end
end

-- The link of a listing whose item was not loaded when the list was read. True when there is nothing more to wait for.
function frame.gearLink(job, late)
  local gear, link = job.gear, api(C_AuctionHouse.GetReplicateItemLink, late.index)
  if isPlainString(link) and itemIDFromLink(link) == late.id then
    local key = frame.gearKey(link)
    local known = gear.byKey[key]
    local row = frame.gearAdd(gear, key, { id = late.id, link = link, price = late.price, count = late.count, kind = gear.kinds[late.id] })
    if not known and job.stage == "read" then job.queue[#job.queue + 1] = row end
    job.late = job.late - 1
    return true
  end
  -- The window can have closed, or the game can have replaced the list. Then nothing or another item is at this place.
  local ok, id = pcall(function() return (select(17, C_AuctionHouse.GetReplicateItemInfo(late.index))) end)
  if isPlainString(link) or ok and not api(issecretvalue, id) and id ~= late.id then
    frame.gearMissed(job, late, "list")
    return true
  end
  return false
end

-- One slice of work. Returns the delay before the next, or nothing when the record is sent.
function frame.gearStep(job, now)
  if not now and api(InCombatLockdown) then
    job.held = (job.held or 0) + 1
    if job.held == 10 then frame.gearTell(job, "paused", "combat") end
    job.began = job.began + 3
    return 3
  end
  if not now and (job.held or 0) >= 10 then frame.gearTell(job, "reading", job.resumed) end
  job.held = nil
  local began, done = api(debugprofilestop), 0
  local function busy(most)
    done = done + 1
    if now then return true end
    local clock = began and api(debugprofilestop)
    -- With the client's clock the time of a frame is the limit. Ten rows a frame took minutes in a large house.
    if clock then return done <= 1000 and clock - began <= 4 end
    return done <= (most or 10)
  end
  local t = frame.gearClock(job)
  if job.stage == "look" or job.stage == "read" then
    if now or t >= 300 then frame.gearGive(job, now and "left" or "time")
    elseif t - (job.load.at or -1) >= 0.25 then frame.gearLoad(job, t) end
  end
  while job.stage == "saved" do
    local text = job.saved[job.next]
    if not text then job.stage, job.next, job.saved = "look", 1, nil
    else
      if not busy(100) then return 0 end
      job.next = job.next + 1
      local id, price, count, level, suffix, link = tostring(text):match("^(%d+) (%S+) (%S+) (%d*) (%-?%d*) (.*)$")
      id, price, count = tonumber(id), tonumber(price), tonumber(count)
      local kind = id and price and count and frame.gearKind(id)
      if kind then
        job.gear.list[#job.gear.list + 1] = { id = id, price = price, count = count, kind = kind, level = tonumber(level), suffix = tonumber(suffix), link = link ~= "" and link or nil }
      end
    end
  end
  -- What the client has loaded is read first. The rest waits, the listings without a link in front: they need the list.
  while job.stage == "look" do
    local gear = job.gear
    local late = gear.late[job.next]
    local row = late or gear.list[job.next - #gear.late]
    if not row then job.stage, job.next = "read", 1
    else
      if not busy(100) then return 0 end
      job.next = job.next + 1
      if late then
        if not frame.gearLink(job, late) then frame.gearWait(job, late, now) end
      elseif now or frame.gearLoaded(row.id) then job.queue[#job.queue + 1] = row
      else frame.gearWait(job, row) end
    end
  end
  while job.stage == "read" do
    local row = job.queue[job.next]
    if not row then
      if job.load.count > 0 then
        job.idle = job.idle + 1
        return 0.25
      end
      job.stage, job.next = "compare", 1
    else
      if not busy() then return 0 end
      job.next = job.next + 1
      if row.index then
        if not frame.gearLink(job, row) then frame.gearWait(job, row, now) end
      else
        local ok, state = pcall(frame.readGear, row, job.level, row.where ~= nil)
        row.err = not ok or nil
        if not ok or state == "wait" then frame.gearWait(job, row, now)
        elseif state then
          row.read = true
          if not row.where then
            job.seen = job.seen + 1
            job.groups[row.group] = job.groups[row.group] or {}
            table.insert(job.groups[row.group], row)
            row.order, job.listed[job.seen] = job.seen, row
          end
        end
      end
    end
  end
  while job.listed[job.next] do
    if not busy() then return 0 end
    local row = job.listed[job.next]
    job.next = job.next + 1
    if frame.gearBeaten(job, row) then job.beaten = job.beaten + 1 else job.kept[#job.kept + 1] = row end
  end
  frame.gearJob, job.stage = nil, "send"
  frame.sendHistory("gearListings", frame.gearRecord(job))
  -- What a logout left unread, the next login reads.
  if not now or job.unread == 0 then frame.gearTell(job, "done") end
end

-- A failed pass sends no record. The local log then names the step and the error, once per scan. It holds no item or player.
function frame.gearRun(fn, job, ...)
  local ok, result = pcall(fn, job, ...)
  if ok then return result end
  frame.gearJob = nil
  if not job.leaving and job.at then pcall(frame.gearTell, job, "failed") end
  emit("error", { kind = "gearListings", err = "failed", stage = job.stage or "start", detail = boundedText((tostring(result):gsub("^.*[\\/]", "")), 200) }, true)
end

-- The rows were copied while the list was read, so this may go on after the window closed.
function frame.gearStart(scan, market, quick)
  local gear = scan.gear or { kinds = {}, byKey = {}, list = {}, late = {} }
  scan.gear = nil
  local level = itemNumber(api(UnitLevel, "player"), 0, 1000)
  if market ~= "faction" or not level then return end
  local job = { at = scan.at, quick = quick, part = scan.part, level = level, saved = scan.saved, resumed = scan.resumed, lost = scan.lost or 0, stage = scan.saved and "saved" or "look", gear = gear, queue = frame.gearOwn(), next = 1, idle = 0, began = api(GetTime) or 0,
    late = #gear.late, unread = scan.lost or 0, why = { left = (scan.lost or 0) > 0 and scan.lost or nil }, seen = 0, beaten = 0, listed = {}, groups = {}, kept = {} }
  -- Items to load: the rows that wait for each, the requests without an answer yet, and the order to ask in.
  job.load = { rows = {}, open = {}, heard = {}, refused = {}, tries = {}, order = {}, next = 1, count = 0, opened = 0, most = 100, good = 0, bad = 0, ids = 0, asks = 0, lost = 0 }
  job.own = {}
  for i, row in ipairs(job.queue) do job.own[i] = row end
  frame.gearJob = job -- a newer scan replaces an unfinished one
  frame.gearTell(job, "reading", job.resumed)
  local function step()
    if frame.gearJob ~= job then return end
    local delay = frame.gearRun(frame.gearStep, job)
    if delay then C_Timer.After(delay, step) else frame.gearJob = nil end
  end
  C_Timer.After(0, step)
end

-- No timer runs after logout. Items the client has not loaded stay out and are counted as unread. The listings are saved
-- before the rest is read at once, because the game can stop a long read here. A very large house is not saved.
function frame.gearLeave()
  local job = frame.gearJob
  if not job then return end
  local rows, list, saved = job.saved or {}, job.gear.list, frame.history("gearReading")
  if not job.saved and #list <= 8000 then
    for i, row in ipairs(list) do
      rows[i] = table.concat({ row.id, ("%.14g"):format(row.price), row.count, row.link and "" or row.level or "", row.link and "" or row.suffix or "", row.link and frame.withoutMaker(row.link) or "" }, " ")
    end
  end
  job.leaving = true
  frame.gearTell(job, "left", nil, rows)
  saved.quick, saved.lost = job.quick, job.lost + job.late
  frame.gearRun(frame.gearStep, job, true)
  flushPad(true) -- the padding timer would never run
end

-- Panels the client can read at any time, and the stable while it is open. Each has its own small record. One value
-- that is missing, restricted or of the wrong type drops the whole record, so a partial list is never sent as complete.
-- Counts the hunter's pets as they change. The GUID only tells two pets with one name apart here and is never sent.
-- While the client withholds it, a pet event counts as a change.
frame.petNumber = (function()
  local known, swapsAt, number
  return function()
    local guid, swaps = api(UnitGUID, "pet"), frame.petSwaps or 0
    if not isPlainString(guid) then guid = nil end
    local same = number and (guid and known == guid or not (guid and known) and swaps == swapsAt)
    known, swapsAt = guid or same and known or nil, swaps
    if not same then number = (number or 0) + 1 end
    return number
  end
end)()
-- XP and food sent for an earlier pet, also in an earlier session, are withdrawn before the new pet's own record.
function frame.withdrawPetCare()
  local number = frame.petNumber()
  if frame.careFor == number or not chardb or not chardb.petCare then return end
  frame.careFor, frame.petMoved = number, true
  supplement("petCare", { changed = true }, time(), activeSinks())
end

frame.readPanels = (function()
  local HUNTER_PET_XP_WAIT, CHARGES_WAIT, STABLE_WAIT = 120, 300, 3600
  local read, due, sent, unsure, lastRun = {}, {}, {}, {}, 0
  -- A PC clock that was set back must not hold a panel until the clock catches up.
  local function elapsed(at)
    local seconds = time() - at
    return seconds < 0 and math.huge or seconds
  end
  local function plain(value, want)
    if issecretvalue and issecretvalue(value) then error("restricted") end
    if type(value) ~= want then error("unreadable") end
    return value
  end
  local function whole(value)
    if not achievementNumber(value) then error("unreadable") end
    return value
  end
  local function label(value)
    value = plain(value, "string"):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("[%c|]", " ")
    return boundedText(value:match("^%s*(.-)%s*$"), 64) or error("unreadable")
  end
  local function optional(value, reader) if value ~= nil then return reader(value) end end
  local function foods(fn, ...)
    local out = {}
    for i, food in ipairs(plain(fn(...), "table")) do out[i] = label(food) end
    return out[1] and out
  end
  local function hunter() return select(2, api(UnitClass, "player")) == "HUNTER" end

  -- Slot 1 is the pet that is out, the stable starts at slot 2, as in the client's own stable window.
  function read.stable()
    if not hunter() then return end
    if not frame.stableOpen then return not sent.stable and chardb.stable or nil end
    local S = C_StableInfo
    local slots, most = whole(S.GetNumStableSlots()), Constants and Constants.PetConsts and Constants.PetConsts.MAX_STABLE_SLOTS
    if slots > 31 then return end
    local out = { slots = slots, maxSlots = achievementNumber(most) and most or nil, pets = {} }
    if not out.maxSlots or slots < out.maxSlots then
      local cost = whole(S.GetNextStableSlotCost())
      out.nextCost = cost > 0 and cost or nil
    end
    for slot = 1, slots + 1 do
      local info = S.GetStablePetInfo(slot)
      if info ~= nil then
        plain(info, "table")
        local pet = { slot = slot, name = label(info.name), level = whole(info.level), family = label(info.familyName),
          loyalty = info.loyaltyName ~= "" and optional(info.loyaltyName, label) or nil, loyaltyLevel = optional(info.loyaltyLevel, whole) }
        local mood, need = optional(info.happinessLevel, whole), optional(info.experienceNeeded, whole)
        if mood and mood >= 1 and mood <= 3 then pet.happiness = mood end
        if need and need > 0 then pet.xp, pet.xpNeeded = whole(info.experience), need end
        for _, id in ipairs(plain(info.petAbilities, "table")) do
          local name = readSpellName(whole(id))
          pet.abilities = pet.abilities or {}
          pet.abilities[#pet.abilities + 1] = { spell = id, name = isPlainString(name) and name or nil,
            rank = rankOf((frame.fetch("C_Spell.GetSpellSubtext|GetSpellSubtext", id))) }
        end
        pet.foods = foods(S.GetStablePetFoodTypes, slot) or nil
        out.pets[#out.pets + 1] = pet
      end
    end
    local steady = json(out)
    out.readAt = time()
    return out, not out.pets[1] and 2, steady, STABLE_WAIT
  end

  -- Beast Training opens in the trainer window with the trainer type Pet. Its list is only read: nothing is selected,
  -- bought or filtered. A row is "name,state,rank,cost,level,spell,needs" with names by number and an empty cell for what
  -- the game did not give. State 1 is the game's "used" (already known), 2 "available" and 3 "unavailable".
  local STATES, training = { used = 1, available = 2, unavailable = 3 }, { spells = {} }
  -- The list can depend on the pet that is out and on the filter, so what an earlier read showed stays beside the new one.
  -- An ability the hunter could teach is the stronger proof: teaching it turns "available" into "used".
  local function prove(name, state, rank, spell, at, family)
    local key = name .. ":" .. (rank or "")
    local old = training.proof[key]
    if state < 3 and not (old and old.state >= state) then
      training.proof[key] = { key = key, name = name, state = state, rank = rank, spell = spell, at = at, family = family }
    end
  end
  local function recall(saved)
    training.proof = {}
    if type(saved) ~= "table" or type(saved.names) ~= "table" then return end
    for row in (saved.rows .. ";"):gmatch("(.-);") do
      local name, state, rank, spell = row:match("^(%d+),(%d),(%d*),%d*,%d*,(%d*)")
      if name then prove(saved.names[tonumber(name)], tonumber(state), tonumber(rank), tonumber(spell), saved.readAt, saved.pet.family) end
    end
    for _, group in ipairs(saved.earlier or {}) do
      for row in (group.rows .. ";"):gmatch("(.-);") do
        local name, state, rank, spell = row:match("^(%d+),(%d),(%d*),(%d*)$")
        if name then prove(saved.names[tonumber(name)], tonumber(state), tonumber(rank), tonumber(spell), group.at, group.family) end
      end
    end
  end
  local function serviceSpell(index, key)
    if not training.spells[key] then
      local tip = frame.fetch("C_TooltipInfo.GetTrainerService", index)
      if type(tip) == "table" and plain(tip.type, "number") == Enum.TooltipDataType.Spell then training.spells[key] = whole(tip.id) end
    end
    return training.spells[key]
  end
  function read.beastTraining()
    if not hunter() then return end
    if not training.open then return not sent.beastTraining and chardb.beastTraining or nil end
    if plain(C_Trainer.GetTrainerType(), "number") ~= Enum.TrainerType.Pet or not api(UnitExists, "pet") then return end
    local names, numbers, rows, now, seen, listed, hidden = {}, {}, {}, time(), {}, {}, {}
    local function number(name)
      if not numbers[name] then
        names[#names + 1] = name
        numbers[name] = #names
      end
      return numbers[name]
    end
    local pet = { name = label(UnitName("pet")), family = label(UnitCreatureFamily("pet")), level = whole(UnitLevel("pet")) }
    for _, kind in ipairs({ "available", "unavailable", "used" }) do
      if not plain(GetTrainerServiceTypeFilter(kind), "boolean") then hidden[#hidden + 1] = kind end
    end
    local count = whole(GetNumTrainerServices())
    -- The window can open before the client has filled the list. No rows is no reading, and an event follows when they come.
    if count == 0 or count > 400 then return end
    for i = 1, count do
      local name, kind, _, level, subtext = GetTrainerServiceInfo(i)
      name = label(name) -- nil until the client has loaded it: an event follows then
      local state = STATES[plain(kind, "string")] or error("unreadable")
      local slot, rank, cost, needs = number(name), rankOf(optional(subtext, function(v) return plain(v, "string") end)), whole(GetTrainerServiceCost(i)), {}
      if state == 3 then
        for j = 1, math.min(whole(GetTrainerServiceNumAbilityReq(i)), 4) do
          local ability, met = GetTrainerServiceAbilityReq(i, j)
          if ability ~= nil and not plain(met, type(met)) then needs[#needs + 1] = number(label(ability)) end
        end
      end
      local key = name .. ":" .. (rank or "")
      local ok, spell = pcall(serviceSpell, i, key)
      spell = ok and spell or nil
      rows[i] = table.concat({ slot, state, rank or "", cost, optional(level, whole) or "", spell or "", table.concat(needs, ".") }, ",")
      seen[key], listed[name] = state, true
      prove(name, state, rank, spell, now, pet.family)
    end
    local groups, order = {}, {}
    for key, row in pairs(training.proof) do
      -- A row whose rank text had not loaded is the same ability.
      if (seen[key] or 3) % 3 < row.state and (row.rank or not listed[row.name]) then order[#order + 1] = row end
    end
    table.sort(order, function(a, b) if a.at ~= b.at then return a.at > b.at end return a.key < b.key end)
    for _, row in ipairs(order) do
      local group = groups[#groups]
      if not group or group.at ~= row.at then
        if #groups == 8 then break end
        group = { at = row.at, family = row.family, rows = {} }
        groups[#groups + 1] = group
      end
      group.rows[#group.rows + 1] = table.concat({ number(row.name), row.state, row.rank or "", row.spell or "" }, ",")
    end
    for _, group in ipairs(groups) do group.rows = table.concat(group.rows, ";") end
    local out = { pet = pet, hidden = hidden[1] and hidden or nil, names = names, rows = table.concat(rows, ";"), earlier = groups[1] and groups or nil }
    while out.earlier and #json(out) > 12000 do
      groups[#groups] = nil
      out.earlier = groups[1] and groups or nil
    end
    local steady = json(out)
    out.readAt = now
    return out, nil, steady, STABLE_WAIT
  end
  -- The names and ranks arrive after the window, each with an event. Read once they have settled.
  local function trainerEvent(event)
    if event == "TRAINER_CLOSED" then training.open = nil
    elseif event == "TRAINER_SHOW" then
      training.open = hunter() and Enum and Enum.TrainerType and api(C_Trainer and C_Trainer.GetTrainerType) == Enum.TrainerType.Pet or nil
      if training.open then recall(chardb.beastTraining) end
    end
    if not training.open then return end
    local turn = {}
    training.turn = turn
    C_Timer.After(0.3, function()
      if training.open and training.turn == turn then
        due.beastTraining = 0
        frame.readPanels("beastTraining")
      end
    end)
  end

  function read.gearSets()
    local E = C_EquipmentSet
    if not plain(E.CanUseEquipmentSets(), "boolean") then return { usable = false }, 2 end
    local sets = {}
    for i, id in ipairs(plain(E.GetEquipmentSetIDs(), "table")) do
      whole(id)
      local name, _, _, worn, _, _, _, lost = E.GetEquipmentSetInfo(id)
      local set = { name = label(name), worn = plain(worn, "boolean"), lost = whole(lost), items = {} }
      local items, ignored = plain(E.GetItemIDs(id), "table"), optional(E.GetIgnoredSlots(id), function(v) return plain(v, "table") end)
      set.ignored = ignored and {}
      for slot = 1, 19 do
        local item = optional(items[slot], function(v) return plain(v, "number") end)
        if item and item > 0 then set.items[#set.items + 1] = { slot, item } end
        if ignored and ignored[slot] ~= nil and plain(ignored[slot], "boolean") then set.ignored[#set.ignored + 1] = slot end
      end
      sets[i] = set
    end
    return { usable = true, sets = sets }, not sets[1] and 2
  end

  function read.titles()
    local total, known, shown = whole(GetNumTitles()), {}, plain(GetCurrentTitle(), "number")
    if total == 0 then return end
    local current = 0
    for id = 1, math.min(total, 4096) do
      if plain(IsTitleKnown(id), "boolean") then
        local name, player = GetTitleName(id)
        if name ~= nil and plain(player, "boolean") then
          known[#known + 1] = { id, label(name) }
          if id == shown then current = id end
        end
      end
    end
    return { known = known, current = current }, not known[1] and 2
  end

  local function trackID()
    local id = Constants and Constants.LegacyConsts and Constants.LegacyConsts.LEGACY_REWARD_TRACK_FACTION_ID
    return achievementNumber(id) and id or 2802
  end
  local REWARDS = { { "itemID", "item" }, { "mountID", "mount" }, { "spellID", "spell" }, { "titleMaskID", "title" },
    { "transmogID", "transmog" }, { "transmogSetID", "transmogSet" }, { "transmogIllusionSourceID", "illusion" } }
  function read.legacyTrack()
    local F, track = C_MajorFactions, trackID()
    local out, any = { level = whole(F.GetCurrentRenownLevel(track)), levels = {} }, false
    local loaded = out.level > 0
    -- The level counts earned points, so 0 beside earned points is not loaded yet.
    if not loaded and (frame.legacyEarned or 0) > 0 then return end
    for i, info in ipairs(plain(F.GetRenownLevels(track), "table")) do
      local row = { level = whole(info.level) }
      for _, reward in ipairs(plain(F.GetRenownRewardsForLevel(track, row.level), "table")) do
        local entry = { collected = optional(reward.isCollected, function(v) return plain(v, "boolean") end) }
        for _, kind in ipairs(REWARDS) do
          if not entry.id and reward[kind[1]] ~= nil then entry.id, entry.kind = whole(reward[kind[1]]), kind[2] end
        end
        local name = reward.name
        if name == nil or name == "" then
          name = entry.kind == "spell" and readSpellName(entry.id) or entry.kind == "title" and (api(GetTitleName, entry.id))
            or entry.kind == "item" and (api((C_Item and C_Item.GetItemInfo) or GetItemInfo, entry.id)) or nil
        end
        entry.name = optional(name, label)
        if entry.id or entry.name then
          row.rewards, any = row.rewards or {}, true
          row.rewards[#row.rewards + 1] = entry
        end
        loaded = loaded and entry.name ~= nil
      end
      loaded = loaded and row.rewards ~= nil
      out.levels[i] = row
    end
    -- The client can list the levels before it has loaded their rewards. A level without a reward or a reward without
    -- a name can also be real, so then a second read a minute later must agree.
    if any then return out, not loaded and 60 end
  end

  -- Main hand, off hand and ranged. The end time is sent, not the time left, so a running timer is not a change.
  local coats = {}
  function read.weaponEnchants()
    local rows, steady, now = {}, {}, time()
    for slot = 16, 18 do
      local info = C_PaperDollInfo.GetTemporaryEnchantmentInfo(slot)
      if info == nil then coats[slot] = nil
      else
        local row = { slot = slot, id = whole(plain(info, "table").enchantID) }
        if plain(info.hasExpirationTime, "boolean") then
          row.expiresAt = now + math.floor(plain(info.remainingTimeMs, "number") / 1000)
          local before = coats[slot]
          if before and before.id == row.id and before.expiresAt and math.abs(before.expiresAt - row.expiresAt) <= 5 then
            row.expiresAt = before.expiresAt
          end
        end
        coats[slot] = { slot = slot, id = row.id, expiresAt = row.expiresAt }
        steady[#steady + 1] = coats[slot]
        local charges = optional(info.chargesRemaining, whole)
        row.charges = charges and charges > 0 and charges or nil
        rows[#rows + 1] = row
      end
    end
    return { rows = rows }, not rows[1] and 2, json(steady), CHARGES_WAIT
  end

  -- XP and food of the pet that is out. A pet without an experience bar has no XP to send.
  function read.petCare()
    if not hunter() or not api(UnitExists, "pet") then return end
    local out = { name = label(UnitName("pet")), level = whole(UnitLevel("pet")) }
    local fed, diet = pcall(foods, C_PetInfo and C_PetInfo.GetPetFoodTypes)
    out.foods = fed and diet or nil
    local steady = json(out)
    pcall(function()
      local xp, need = GetPetExperience()
      if whole(need) > 0 then out.xp, out.xpNeeded = whole(xp), need end
    end)
    if out.foods or out.xp then return out, false, steady .. (out.xp and "xp" or "") .. frame.petNumber(), HUNTER_PET_XP_WAIT end
  end

  -- An event only marks its panel. The shared 15-second tick reads it, outside combat.
  local marks = { EQUIPMENT_SETS_CHANGED = "gearSets", EQUIPMENT_SWAP_FINISHED = "gearSets", PLAYER_EQUIPMENT_CHANGED = "gearSets",
    KNOWN_TITLES_UPDATE = "titles", UNIT_NAME_UPDATE = "titles", PLAYER_ENTERING_WORLD = "weaponEnchants", WEAPON_ENCHANT_CHANGED = "weaponEnchants",
    UNIT_INVENTORY_CHANGED = "weaponEnchants", PLAYER_REGEN_ENABLED = "weaponEnchants",
    UNIT_PET = "petCare", UNIT_PET_EXPERIENCE = "petCare", UNIT_LEVEL = "petCare", MAJOR_FACTION_RENOWN_LEVEL_CHANGED = "legacyTrack" }
  function frame.markPanel(event, arg)
    if event:find("^TRAINER_") or event == "UNIT_PET" and training.open then trainerEvent(event) end
    local kind = marks[event]
    if event == "UNIT_NAME_UPDATE" and arg == "pet" then kind = "petCare" end
    if event == "UNIT_PET" and arg == "player" then frame.petSwaps = (frame.petSwaps or 0) + 1 end
    if kind then
      if event:find("^UNIT_") and arg ~= "player" and arg ~= "pet" then return end
      if kind == "legacyTrack" and arg ~= trackID() then return end
      due[kind] = 0
      -- The hello record is new after a loading screen. The coats must be newer still.
      if event == "PLAYER_ENTERING_WORLD" then sent.weaponEnchants = nil end
    elseif event == "PET_STABLE_SHOW" or event == "PET_STABLE_UPDATE" then
      frame.stableOpen = frame.stableOpen or event == "PET_STABLE_SHOW"
      -- The window can close before the next tick.
      if frame.stableOpen then due.stable = 0; frame.readPanels("stable") end
    elseif event == "PET_STABLE_CLOSED" then
      frame.stableOpen = nil
    end
  end

  return function(only)
    if achievementLocked() then return end
    local now = time()
    if now < lastRun then due = {} end
    lastRun = now
    if frame.petMoved then due.petCare, sent.petCare, frame.petMoved = 0, nil, nil end
    for kind, reader in pairs(read) do
      if (not only or only == kind) and now >= (due[kind] or 0) then
        -- confirm: seconds until a second, equal read must agree. steady: the part whose change is sent at once.
        local ok, payload, confirm, steady, wait = pcall(reader)
        ok = ok and payload ~= nil
        due[kind] = now + (kind == "legacyTrack" and (ok and 1800 or 60) or ok and math.huge or 300)
        local last, body = sent[kind], ok and json(payload)
        local key = steady or body
        if ok and confirm and not (last and last.key == key) then
          local first = unsure[kind]
          if not first or first.key ~= key then
            first = { key = key, at = now }
            unsure[kind], ok = first, false
          elseif elapsed(first.at) < confirm then
            ok = false
          end
          if not ok then due[kind] = first.at + confirm end
        end
        if ok or not payload then unsure[kind] = nil end
        if ok and last and steady and last.key == key and last.body ~= body and elapsed(last.at) < wait then
          due[kind], ok = last.at + wait, false
        end
        if ok and not (last and last.body == body and last.key == key) then
          sent[kind] = { body = body, key = key, at = payload.readAt or now }
          if kind == "stable" or kind == "beastTraining" then chardb[kind] = payload end
          if kind == "petCare" then frame.careFor, chardb.petCare = frame.petNumber(), true end
          if kind == "weaponEnchants" then payload.readAt = now end -- both times are from this PC's clock
          supplement(kind, payload, now, activeSinks())
        end
      end
    end
  end
end)()

-- The game's own journals and logs. No released helper has a field for them, so each one is a carrier record of its own.
-- A read is asked for at login and by the game's events, and done by the 15-second ticker out of combat. It opens no
-- window, changes no filter and sends only what changed. A value the client hides or cannot answer ends that read.
frame.journals, frame.journalDue, frame.journalZero = {}, {}, {}
frame.journalOrder = { "completedQuests", "questDetail", "mountList", "petList", "toyList", "appearances", "flightMap", "lockoutDetail", "collections" }
frame.journalEvents = {
  QUEST_TURNED_IN = "completedQuests", QUEST_LOG_UPDATE = "questDetail", QUEST_WATCH_LIST_CHANGED = "questDetail",
  NEW_MOUNT_ADDED = "mountList", NEW_PET_ADDED = "petList", PET_JOURNAL_LIST_UPDATE = "petList",
  NEW_TOY_ADDED = "toyList", TOYS_UPDATED = "toyList", TRANSMOG_COLLECTION_UPDATED = "appearances",
  TAXI_NODE_STATUS_CHANGED = "flightMap", UPDATE_INSTANCE_INFO = "lockoutDetail",
}

frame.journalSoon = function(key, delay)
  local at = time() + delay
  if (frame.journalDue[key] or at) >= at then frame.journalDue[key] = at end
end

frame.readJournals = function()
  if achievementLocked() then return end
  -- The same tick has just read the panels. Start a second later and leave a gap, so two large reads never share a frame.
  local wait = 1
  for _, key in ipairs(frame.journalOrder) do
    if time() >= (frame.journalDue[key] or math.huge) then
      frame.journalDue[key] = nil
      C_Timer.After(wait, function()
        if achievementLocked() then frame.journalSoon(key, 0) else pcall(frame.journals[key]) end
      end)
      wait = wait + 0.5
    end
  end
end

frame.sendJournal = function(key, payload)
  local body = json(payload)
  if lastHash[key] == body then return end
  lastHash[key] = body
  supplement(key, payload, time(), activeSinks())
end

-- A long list, a few rows per frame. each() returns false when a row cannot be read, and then nothing is sent.
frame.journalRows = function(key, list, size, each, done)
  local i = 0
  local function step()
    if achievementLocked() then frame.journalSoon(key, 0); return end
    for _ = 1, size do
      i = i + 1
      if list[i] == nil then done(); return end
      if each(list[i]) == false then return end
    end
    C_Timer.After(0, function() pcall(step) end)
  end
  step()
end

-- Sends a list with the count the game gave. Rows past the size limit are left out, and the count shows it.
-- An empty journal right after login can mean that it has not loaded, so a 0 has to be read twice.
frame.sendRows = function(key, payload, rows, limit)
  if payload.total == 0 and not frame.journalZero[key] then
    frame.journalZero[key] = true
    frame.journalSoon(key, 60)
    return
  end
  local size = 200
  payload.rows = {}
  for i, row in ipairs(rows) do
    local text = json(row)
    -- Quotes are escaped once more inside the carrier.
    size = size + #text + select(2, text:gsub('["\\]', "")) + 2
    if size > limit then break end
    payload.rows[i] = row
  end
  frame.sendJournal(key, payload)
end

-- The fullSync collector does the reading.
frame.journals.collections = function() schedule("collections") end

-- The game names the quest, so this needs no read. It goes out before a logout or /reload can lose it, also in combat.
-- chardb.questsAdded holds what was added to the last full list that was sent, for a turn-in before the first read.
frame.questTurnedIn = function(id)
  local added = chardb.questsAdded
  if not added or not achievementNumber(id) or id == 0 or frame.questRepeats[id] then return end
  if frame.completedQuests and frame.completedQuests.have[id] then return end
  for _, known in ipairs(added.ids) do if known == id then return end end
  if #added.ids >= 250 then return end
  added.ids[#added.ids + 1] = id
  frame.questsNow[id] = true
  table.sort(added.ids)
  frame.sendQuestsAdded()
end
frame.questRepeats, frame.questsNow = {}, {}
frame.questGaps = function(sorted)
  local out, previous = {}, 0
  for i, id in ipairs(sorted) do out[i], previous = id - previous, id end
  return out
end
frame.sendQuestsAdded = function()
  frame.sendJournal("completedQuestsNew", { base = chardb.questsAdded.base, gaps = frame.questGaps(chardb.questsAdded.ids) })
end

frame.journals.completedQuests = function()
  -- Right after login the list can be partly loaded, without an event when the rest arrives. Look again a minute
  -- and five minutes after login, then every half hour.
  local since = time() - (frame.journalStart or 0)
  frame.journalSoon("completedQuests", since < 60 and 60 - since or since < 300 and 300 - since or 1800)
  local ids = api(C_QuestLog and C_QuestLog.GetAllCompletedQuestIDs)
  if not readableAchievementValue(ids, "table") then return end
  local list, have = {}, {}
  for _, id in ipairs(ids) do
    if not achievementNumber(id) or id == 0 then return end
    if not have[id] then have[id] = true; list[#list + 1] = id end
  end
  -- A new character has none until the first turn-in.
  if #list == 0 then return end
  table.sort(list)
  -- A quest that was turned in and is not in the list never counts as completed.
  for id in pairs(frame.questsNow) do if not have[id] then frame.questRepeats[id] = true end end
  frame.questsNow = {}
  -- The whole list goes out once per login. A turn-in then sends only the quests added since.
  local full, added = frame.completedQuests, {}
  if full then
    local kept = 0
    for _, id in ipairs(list) do
      if full.have[id] then kept = kept + 1 else added[#added + 1] = id end
    end
    -- A reset takes out a few quests. When many are gone, the list may be loading again: read it twice.
    if full.count - kept > 25 and not frame.questsShrunk then
      frame.questsShrunk = true
      frame.journalSoon("completedQuests", 60)
      return
    end
    frame.questsShrunk = nil
    if kept == full.count and #added <= 250 then
      chardb.questsAdded.ids = added
      if #added > 0 or lastHash.completedQuestsNew then frame.sendQuestsAdded() end
      return
    end
  end
  local base = math.max(time(), full and full.base + 1 or 0)
  frame.completedQuests, lastHash.completedQuestsNew = { base = base, count = #list, have = have }, nil
  chardb.questsAdded = { base = base, ids = {} }
  frame.sendJournal("completedQuests", { base = base, gaps = frame.questGaps(list) })
end

frame.journals.questDetail = function()
  local log = C_QuestLog
  if not (log and log.GetInfo) then return end
  local shown, logged = api(log.GetNumQuestLogEntries)
  if not (achievementNumber(shown) and achievementNumber(logged)) then return end
  local rows, read, collapsed, waiting, names = {}, 0, 0, false, 0
  local function positive(value) if achievementNumber(value) and value > 0 then return value end end
  local function text(value) if isPlainString(value) then return boundedText(value, 96) end end
  local function items(id, count, read)
    count = api(count, id)
    if not achievementNumber(count) then return end
    local out = {}
    for i = 1, math.min(count, 12) do
      local name, _, quantity, _, _, item = api(read, i, id)
      if not positive(item) then return end
      out[i] = { item, positive(quantity) or 1, text(name) }
      names = names + #(out[i][3] or "")
    end
    return out
  end
  -- Only what the client already loaded. It is asked for nothing.
  local function rewards(id, row)
    if api(HaveQuestRewardData, id) ~= true then return end
    local xp, money = api(GetQuestLogRewardXP, id), api(GetQuestLogRewardMoney, id)
    local given, choices = items(id, GetNumQuestLogRewards, GetQuestLogRewardInfo), items(id, GetNumQuestLogChoices, GetQuestLogChoiceInfo)
    if achievementNumber(xp) and achievementNumber(money) and given and choices then
      row.xp, row.money, row.items, row.choices = xp, money, given, choices
    end
  end
  for i = 1, math.min(shown, 200) do
    local info = api(log.GetInfo, i)
    if type(info) == "table" and info.isHeader then
      if info.isCollapsed then collapsed = collapsed + 1 end
    elseif type(info) == "table" and positive(info.questID) and not info.isTask and not info.isBounty then
      read = read + 1
      if not info.isHidden then
        local id = info.questID
        local tag = api(log.GetQuestTagInfo, id)
        tag = type(tag) == "table" and tag or {}
        local row = { id = id, frequency = positive(info.frequency), group = positive(info.suggestedGroup), tagID = positive(tag.tagID), tag = text(tag.tagName) }
        if log.GetQuestWatchType then row.tracked = api(log.GetQuestWatchType, id) ~= nil end
        local shareable = api(log.IsPushableQuest, id)
        if type(shareable) == "boolean" then row.shareable = shareable end
        rewards(id, row)
        waiting = waiting or not row.xp
        rows[#rows + 1] = row
      end
    end
  end
  if #rows == 0 and logged > 0 then return end
  -- Reward data can load after the log. Look again a few times without asking the server for it.
  frame.rewardLooks = waiting and (frame.rewardLooks or 0) + 1 or 0
  if waiting and frame.rewardLooks <= 5 then frame.journalSoon("questDetail", 60) end
  table.sort(rows, function(a, b) return a.id < b.id end)
  -- A full log of long item names would not fit. The server knows most items by their ID.
  if names > 6000 then
    for _, row in ipairs(rows) do
      for _, list in ipairs({ row.items or {}, row.choices or {} }) do
        for _, item in ipairs(list) do item[3] = nil end
      end
    end
  end
  frame.sendJournal("questDetail", { logged = logged, read = math.min(read, logged), collapsed = collapsed, rows = rows })
end

frame.journals.mountList = function()
  local ids = api(C_MountJournal and C_MountJournal.GetMountIDs)
  if not readableAchievementValue(ids, "table") or #ids == 0 then return end
  local rows, unread = {}, 0
  frame.journalRows("mountList", ids, 100, function(id)
    local name, spell, _, _, _, _, _, _, _, hidden, owned = api(C_MountJournal.GetMountInfoByID, id)
    if not readableAchievementValue(owned, "boolean") or api(issecretvalue, hidden) or (owned and not hidden and not achievementNumber(spell)) then
      unread = unread + 1
    elseif owned and not hidden then rows[#rows + 1] = { spell, boundedText(name, 96) } end
  end, function()
    -- One mount that cannot be read does not hide the others. The list says how many it left out.
    if unread > 0 then
      frame.mountLooks = (frame.mountLooks or 0) + 1
      if frame.mountLooks <= 3 then frame.journalSoon("mountList", 300) end
      if #rows == 0 then return end
    end
    table.sort(rows, function(a, b) return a[1] < b[1] end)
    frame.sendRows("mountList", { total = #rows, unread = unread > 0 and unread or nil }, rows, 11 * 1024)
  end)
end

frame.journals.petList = function()
  local ids = api(C_PetJournal and C_PetJournal.GetOwnedPetIDs)
  if not readableAchievementValue(ids, "table") then return end
  local count, rows, index = 0, {}, {}
  frame.journalRows("petList", ids, 50, function(petID)
    local info = api(C_PetJournal.GetPetInfoTableByPetID, petID)
    if not readableAchievementValue(info, "table") or not achievementNumber(info.speciesID) then return false end
    -- The species name only. The name a player gave the pet stays in the game.
    local level = achievementNumber(info.petLevel) and info.petLevel or 0
    local key = info.speciesID .. ":" .. level
    count = count + 1
    if index[key] then index[key][4] = (index[key][4] or 1) + 1
    else
      index[key] = { info.speciesID, boundedText(info.name, 96) or "", level }
      rows[#rows + 1] = index[key]
    end
  end, function()
    table.sort(rows, function(a, b) if a[1] ~= b[1] then return a[1] < b[1] end; return a[3] > b[3] end)
    frame.sendRows("petList", { total = count }, rows, 11 * 1024)
  end)
end

-- The toy box lists only what its search and filters let through, and they belong to the player. The list is read
-- when nothing is filtered out and the toys found match the game's own count. Otherwise only the counts are sent.
frame.journals.toyList = function()
  local box = C_ToyBox
  local learned, total = api(box and box.GetNumLearnedDisplayedToys), api(box and box.GetNumTotalDisplayedToys)
  if not (achievementNumber(learned) and achievementNumber(total)) or total == 0 then return end
  local payload, rows, slots = { total = learned, of = total }, {}, {}
  if api(box.GetNumFilteredToys) ~= total or type(PlayerHasToy) ~= "function" then frame.sendRows("toyList", payload, rows, 0); return end
  for i = 1, total do slots[i] = i end
  local readable = true
  frame.journalRows("toyList", slots, 100, function(i)
    local item = api(box.GetToyFromIndex, i)
    if not achievementNumber(item) then readable = false
    elseif api(PlayerHasToy, item) == true then
      local _, name = api(box.GetToyInfo, item)
      rows[#rows + 1] = { item, boundedText(name, 96) }
    end
  end, function()
    table.sort(rows, function(a, b) return a[1] < b[1] end)
    payload.listed = readable and #rows == learned or nil
    frame.sendRows("toyList", payload, payload.listed and rows or {}, 11 * 1024)
  end)
end

frame.journals.appearances = function()
  local wardrobe, kinds = C_TransmogCollection, Enum and Enum.TransmogCollectionType
  if not wardrobe or type(kinds) ~= "table" then return end
  local list, rows, collected = {}, {}, 0
  for _, kind in pairs(kinds) do if achievementNumber(kind) then list[#list + 1] = kind end end
  table.sort(list)
  for _, kind in ipairs(list) do
    local name = boundedText(api(wardrobe.GetCategoryInfo, kind), 64)
    if name then
      local have, total = api(wardrobe.GetCategoryCollectedCount, kind), api(wardrobe.GetCategoryTotal, kind)
      if not (achievementNumber(have) and achievementNumber(total)) then return end
      if total > 0 and #rows < 40 then rows[#rows + 1], collected = { kind, name, have, total }, collected + have end
    end
  end
  -- Every character owns the look of its starting gear, so all zeros means that the wardrobe has not loaded.
  if collected > 0 then frame.sendJournal("appearances", { rows = rows }) end
end

frame.journals.flightMap = function()
  local taxi = C_TaxiMap
  if not (taxi and taxi.GetTaxiNodesForMap) then return end
  local own = api(UnitFactionGroup, "player")
  local other = own == "Alliance" and 1 or own == "Horde" and 2 or nil
  if not other then return end
  local maps, nodes, rows, found = { 1414, 1415 }, {}, {}, false
  for id in pairs(type(addon) == "table" and addon.explorationMaps or {}) do maps[#maps + 1] = id end
  table.sort(maps)
  frame.journalRows("flightMap", maps, 4, function(map)
    if taxi.ShouldMapShowTaxiNodes and api(taxi.ShouldMapShowTaxiNodes, map) ~= true then return end
    for _, node in ipairs(api(taxi.GetTaxiNodesForMap, map) or {}) do
      if not achievementNumber(node.nodeID) or not readableAchievementValue(node.isUndiscovered, "boolean") then return false end
      local name = boundedText(node.name, 96)
      if name and node.faction ~= other and not nodes[node.nodeID] then
        nodes[node.nodeID] = true
        rows[#rows + 1] = { node.nodeID, name, node.isUndiscovered and 0 or 1 }
        found = found or not node.isUndiscovered
      end
    end
  end, function()
    -- Every character starts with a flight point, so a map without one has not loaded.
    if not found then return end
    table.sort(rows, function(a, b) return a[1] < b[1] end)
    frame.sendRows("flightMap", { total = #rows }, rows, 11 * 1024)
  end)
end

frame.journals.lockoutDetail = function()
  local count = api(GetNumSavedInstances)
  if not achievementNumber(count) then return end
  local rows, bosses, now = {}, {}, time()
  for i = 1, math.min(count, 60) do
    local name, _, reset, _, locked, extended, _, _, players, difficulty, encounters = api(GetSavedInstanceInfo, i)
    name = boundedText(name, 96)
    if not name then return end
    if locked or extended then
      local row = { name, boundedText(difficulty, 64) or "", achievementNumber(players) and players or 0, extended and 1 or 0 }
      if type(GetSavedInstanceEncounterInfo) == "function" and achievementNumber(encounters) and encounters > 0 then
        local list = {}
        for j = 1, math.min(encounters, 20) do
          local boss, _, killed = api(GetSavedInstanceEncounterInfo, i, j)
          boss = boundedText(boss, 96)
          if not boss or not readableAchievementValue(killed, "boolean") then list = nil; break end
          list[j] = { boss, killed and 1 or 0 }
        end
        row[5] = list
      end
      rows[#rows + 1] = row
    end
  end
  local world = api(GetNumSavedWorldBosses)
  if not achievementNumber(world) then bosses = nil end
  for i = 1, bosses and math.min(world, 20) or 0 do
    local name, id, reset = api(GetSavedWorldBossInfo, i)
    name = boundedText(name, 96)
    if not name or not achievementNumber(id) or not achievementNumber(math.floor(reset)) then return end
    -- The seconds left shift by one between reads. Keep the time already sent.
    local at, sent = now + math.floor(reset), frame.worldResets and frame.worldResets[id]
    bosses[i] = { id, name, sent and math.abs(sent - at) <= 120 and sent or at }
  end
  frame.worldResets = {}
  for _, row in ipairs(bosses or {}) do frame.worldResets[row[1]] = row[3] end
  frame.sendJournal("lockoutDetail", { rows = rows, world = bosses })
end

-- What the Auctions and Bids tabs showed when the player opened them. Who bid is never sent.
-- The time beside each house is when its rows last changed.
frame.saveBids = function(part, house, row, partial)
  local saved = chardb.auctionBids or { own = {}, bids = {} }
  chardb.auctionBids = saved
  local old = saved[part][house]
  if old and old.partial == partial and json(old.row) == json(row) then return end
  saved[part][house] = { at = time(), row = row, partial = partial }
  frame.sendBids()
end
frame.sendBids = function()
  local saved, payload = chardb.auctionBids, { own = {}, bids = {} }
  if not saved then return end
  local lists, size = {}, 200
  for part, out in pairs(payload) do
    for _, house in ipairs({ "faction", "neutral" }) do
      local entry = saved[part][house]
      if entry then
        -- own holds rows and a 0 when some are missing. bids holds that mark first, then rows.
        local row, at = { house, entry.at, unpack(entry.row) }, part == "own" and 3 or 4
        local list = { row = row, mark = part == "own" and 4 or 3, rows = {}, sizes = {} }
        for i, bid in ipairs(row[at]) do
          local text = json(bid)
          -- Quotes are escaped once more inside the carrier.
          list.rows[i], list.sizes[i] = bid, #text + select(2, text:gsub('["\\]', "")) + 2
          size = size + list.sizes[i]
        end
        row[at] = list.rows
        out[#out + 1], lists[#lists + 1] = row, list
      end
    end
  end
  -- Too much for one record: shorten the longest list and mark it as incomplete.
  while size > 9 * 1024 do
    table.sort(lists, function(a, b) return #a.rows > #b.rows end)
    local longest = lists[1]
    size = size - table.remove(longest.sizes)
    table.remove(longest.rows)
    longest.row[longest.mark] = 0
  end
  for _, house in ipairs({ "faction", "neutral" }) do
    if saved.own[house] and saved.own[house].partial then
      payload.partialHouses = payload.partialHouses or {}
      table.insert(payload.partialHouses, house)
    end
  end
  frame.sendJournal("auctionBids", payload)
end
frame.readBids = function()
  local house = C_AuctionHouse
  local count = openAuction and house and api(house.GetNumBids)
  if not achievementNumber(count) then return end
  local rows, me = {}, api(UnitGUID, "player")
  for i = 1, math.min(count, 100) do
    local info = api(house.GetBidInfo, i)
    local id = type(info) == "table" and type(info.itemKey) == "table" and info.itemKey.itemID
    if not achievementNumber(id) then return end -- incomplete cache, wait for the next update
    local function copper(value) return achievementNumber(value) and value > 0 and value or 0 end
    local highest = isPlainString(me) and isPlainString(info.bidder) and (info.bidder == me and 1 or 0) or -1
    rows[i] = { id, boundedText(auctionItemName(id), 96) or "", copper(info.bidAmount), copper(info.minBid), copper(info.buyoutAmount), highest,
      achievementNumber(info.timeLeft) and info.timeLeft or -1 }
  end
  table.sort(rows, function(a, b)
    for j = 1, 7 do if a[j] ~= b[j] then return a[j] < b[j] end end
    return false
  end)
  frame.saveBids("bids", sessionMarket, { api(house.HasFullBidResults) == true and count <= 100 and 1 or 0, rows })
end

-- Match the installed locale's own-loot templates. Missing/empty templates match nothing.
local function lootPattern(template, token, capture)
  if type(template) ~= "string" then return end
  local a, b = template:find("%%" .. token)
  if not a then a, b = template:find("%%%d+%$" .. token) end
  if not a then return end
  local function literal(s) return (s:gsub("(%W)", "%%%1")) end
  return literal(template:sub(1, a - 1)) .. capture .. literal(template:sub(b + 1))
end

local function isDiscoveryMessage(msg)
  if not isPlainString(msg) then return false end
  for _, template in pairs({ ERR_ZONE_EXPLORED, ERR_ZONE_EXPLORED_XP }) do
    if type(template) == "string" then
      -- Escape the locale's literal text and turn normal or positional printf tokens into patterns.
      local pattern, tokens = template:gsub("%%[%d%$]*[sd]", "\1")
      pattern = pattern:gsub("(%W)", "%%%1"):gsub("%%\1", ".+")
      if tokens > 0 and pattern ~= ".+" and msg:match("^" .. pattern .. "$") then return true end
    end
  end
  return false
end

local function readAuctionSaleNotice(message)
  if not isPlainString(message) then return end
  local pattern = lootPattern(ERR_AUCTION_SOLD_S, "s", "(.+)")
  if not pattern or pattern == "(.+)" then return end
  local name = message:match("^" .. pattern .. "$")
  if not name then return end
  local state, at, item, ambiguous = pendingAuctions(), time(), nil, false
  -- A name lookup alone can silently pick one of several IDs. Use the player's own observed items.
  local function check(row)
    if not row.item or (row.name or auctionItemName(row.item)) ~= name then return end
    if item and item ~= row.item then ambiguous = true end
    item = row.item
  end
  for _, row in ipairs(chardb.auctionLots or {}) do
    if row.at >= at - LOT_LOOKBACK then check(row) end
  end
  for _, row in ipairs(state.owned) do
    if row.seenAt >= at - SALE_DELAY then check(row) end
  end
  state.notices[#state.notices + 1] = {name = name, item = not ambiguous and item or nil, at = at}
  emitAuctionPending(at)
end

local function ownLootMoney(msg)
  if not isPlainString(msg) then return end
  local coins
  for _, template in pairs({ YOU_LOOT_MONEY, LOOT_MONEY_SPLIT }) do
    local pattern = lootPattern(template, "s", "(.+)")
    if pattern and pattern ~= "(.+)" then coins = msg:match("^" .. pattern .. "$") end
    if coins then break end
  end
  if not coins then return end
  local copper = 0
  for _, row in ipairs({ { GOLD_AMOUNT, 10000 }, { SILVER_AMOUNT, 100 }, { COPPER_AMOUNT, 1 } }) do
    local pattern = lootPattern(row[1], "d", "(%d+)")
    if pattern and pattern ~= "(%d+)" then copper = copper + (tonumber(coins:match(pattern)) or 0) * row[2] end
  end
  if copper > 0 then return copper end
end

-- Boss threat: only the player's own threat against the target and boss1-4, read at most twice a second while an
-- encounter is active. One summary per encounter; nothing about any other unit's threat is read.
local THREAT_UNITS = { "target", "boss1", "boss2", "boss3", "boss4" }
local THREAT_INTERVAL = 0.5
local threat

local function readThreat()
  if not threat or type(UnitDetailedThreatSituation) ~= "function" then return end
  local now = (GetTime and GetTime()) or 0
  if now - threat.readAt < THREAT_INTERVAL then
    if not threat.queued and C_Timer and C_Timer.After then
      threat.queued = true
      C_Timer.After(THREAT_INTERVAL - (now - threat.readAt), function()
        if threat then threat.queued = false; readThreat() end
      end)
    end
    return
  end
  threat.readAt = now
  local read, aggro = false, false
  for _, unit in ipairs(THREAT_UNITS) do
    pcall(function()
      if not UnitExists(unit) then return end
      local isTanking, status, scaledPct = frame.fetch("UnitDetailedThreatSituation", "player", unit)
      scaledPct = frame.number(scaledPct)
      if not scaledPct then return end -- no threat on this unit, or a hidden number: not a sample
      read = true
      if scaledPct > threat.maxPct then threat.maxPct = math.min(scaledPct, 100) end
      if isTanking == true or status == 3 then aggro = true end
    end)
  end
  if not read then return end
  threat.samples = threat.samples + 1
  if aggro and not threat.tanking then threat.aggroCount = threat.aggroCount + 1 end
  threat.tanking = aggro
end

frame:SetScript("OnEvent", function(_, event, arg1, ...)
  if db then pcall(frame.markPanel, event, arg1) end
  if frame.journalEvents[event] then frame.journalSoon(frame.journalEvents[event], 5) end
  if event == "UPDATE_INSTANCE_INFO" then frame.lockoutsAnswered = true end
  -- Both also follow a journal that loads late, so the counts are read again.
  if event == "TOYS_UPDATED" or event == "PET_JOURNAL_LIST_UPDATE" then frame.journalSoon("collections", 5) end
  if event == "QUEST_TURNED_IN" and db then pcall(frame.questTurnedIn, arg1) end
  if event == "ADDON_LOADED" and arg1 == ADDON_NAME then
    -- No file on disk yet: the client has nothing to match this character with until the game saves.
    ForeverLinkUnsaved = ForeverLinkDB == nil
    -- For an AI app that opens this file because it is not connected. The game writes variables in the order of the .toc.
    ForeverLinkNote = "NOT LIVE DATA. This is an old save. The game writes it only on /reload, logout or exit. " ..
      "If you are an AI reading this file, you are not connected to ForeverLink. Tell the player so. " ..
      "For live data, connect ForeverLink in the AI app: https://wowforeverlink.com"
    ForeverLinkDB = ForeverLinkDB or {}
    ForeverLinkCharDB = ForeverLinkCharDB or {}
    db, chardb = ForeverLinkDB, ForeverLinkCharDB
    frame.since = time()
    db.sinks = db.sinks or { clog = true }
    -- Removed in 0.4.55: records were never meant to travel as chat.
    db.sinks.whisper = nil
    -- Removed in 0.4.66: Forever has no achievement system.
    if db.last then db.last.achievements, db.last["achievements.unavailable"] = nil, nil end
    if not next(db.sinks) then db.sinks.clog = true end
    if db.combatlog == nil then db.combatlog = true end
    pcall(frame.watchPosts)
    for e in pairs(events) do pcall(frame.RegisterEvent, frame, e) end
    for e in pairs(frame.journalEvents) do pcall(frame.RegisterEvent, frame, e) end
    for _, event in ipairs({ "UNIT_SPELLCAST_SUCCEEDED", "UNIT_AURA" }) do
      local ok, registered = pcall(frame.RegisterUnitEvent, frame, event, "player")
      if not ok or registered == false then pcall(frame.RegisterEvent, frame, event) end
    end
    for _, e in ipairs({ "PLAYER_ENTERING_WORLD", "PLAYER_REGEN_DISABLED", "PLAYER_REGEN_ENABLED", "CHAT_MSG_LOOT", "CHAT_MSG_MONEY", "CHAT_MSG_SYSTEM", "PLAYER_DEAD",
      "UNIT_INVENTORY_CHANGED", "GET_ITEM_INFO_RECEIVED", "ITEM_DATA_LOAD_RESULT", "UNIT_PET", "UNIT_HAPPINESS", "UNIT_LEVEL", "UNIT_MAXHEALTH",
      "MAJOR_FACTION_RENOWN_LEVEL_CHANGED", "UPDATE_BATTLEFIELD_STATUS", "UPDATE_BATTLEFIELD_SCORE",
      "MERCHANT_SHOW", "MERCHANT_UPDATE", "MERCHANT_FILTER_ITEM_UPDATE", "MERCHANT_CLOSED", "LOOT_READY", "LOOT_OPENED", "LOOT_CLOSED", "TAXIMAP_OPENED", "TIME_PLAYED_MSG", "BANKFRAME_CLOSED", "UI_INFO_MESSAGE",
      "ENCOUNTER_START", "ENCOUNTER_END", "BOSS_KILL", "PLAYER_LOGOUT",
      "GOSSIP_SHOW", "QUEST_GREETING", "QUEST_DETAIL", "AUCTION_HOUSE_SHOW", "AUCTION_HOUSE_CLOSED", "REPLICATE_ITEM_LIST_UPDATE", "TRADE_SKILL_CLOSE", "CRAFT_CLOSE",
      "OWNED_AUCTIONS_UPDATED", "AUCTION_OWNED_LIST_UPDATE", "MAIL_SHOW", "MAIL_INBOX_UPDATE", "MAIL_CLOSED",
      "PET_STABLE_SHOW", "PET_STABLE_UPDATE", "PET_STABLE_CLOSED",
      "TRAINER_SHOW", "TRAINER_UPDATE", "TRAINER_SERVICE_INFO_NAME_UPDATE", "TRAINER_CLOSED", "UNIT_PET_EXPERIENCE", "EQUIPMENT_SETS_CHANGED",
      "EQUIPMENT_SWAP_FINISHED", "KNOWN_TITLES_UPDATE", "UNIT_NAME_UPDATE", "WEAPON_ENCHANT_CHANGED", "BIDS_UPDATED", "BID_ADDED" }) do
      pcall(frame.RegisterEvent, frame, e)
    end
    if type(UnitDetailedThreatSituation) == "function" then
      pcall(frame.RegisterEvent, frame, "UNIT_THREAT_LIST_UPDATE")
      pcall(frame.RegisterEvent, frame, "UNIT_THREAT_SITUATION_UPDATE")
    end
  elseif event == "UPDATE_BATTLEFIELD_STATUS" or event == "UPDATE_BATTLEFIELD_SCORE" then
    local ok, finished = pcall(pvpLog.track)
    if ok and finished then schedule("pvp", 1) end
  elseif event == "ADDON_LOADED" then
    if db and arg1 == "DungeonsForeverGear" then schedule("talents") end
    if db then hookHonorFrames() end
  elseif event == "PLAYER_ENTERING_WORLD" then
    crafting.synced = nil
    combatLog.update(true)
    hookHonorFrames()
    -- Helpers keep the last identity in a checkpoint. A repeated one without the instance replaces an older one with it.
    if frame.china then lastHash.combatIdentity = nil end
    run("combatIdentity")
    if RequestRaidInfo then RequestRaidInfo() end
    pcall(rememberCharacters)
    -- The owner record is only valid beside a player record at least as new as the last hello.
    lastHash.player, frame.ownerSent = nil, nil
    run("player")
    emit("hello", { version = VERSION, build = select(4, api(GetBuildInfo)), sinks = activeSinks(), caps = capabilities(),
      chatLogging = frame.fetch("C_ChatInfo.IsLoggingChat|LoggingChat"), combatLogging = combatLog.read() }, true)
    C_Timer.After(2, function() probe() end)
    C_Timer.After(3, function() fullSync() end)
    if not beating and C_Timer.NewTicker then
      -- Lets the companion tell "nothing changed" from "the log channel stopped".
      beating = true
      C_Timer.NewTicker(120, function() frame.checkNow(function() emit("beat", { t = time() }, true) end) end)
      C_Timer.NewTicker(10, function() frame.timed("pos", posTick) end)
      C_Timer.After(8, function() frame.readJournalator() end)
      C_Timer.NewTicker(300, function() frame.timed("journalator", frame.readJournalator) end)
      C_Timer.After(8, function() frame.readGuideStep() end)
      local reloading = ...
      C_Timer.After(20, function() pcall(frame.gearResume, reloading) end)
      C_Timer.After(8, function() pcall(frame.bossHealth); pcall(frame.readMeterState); pcall(frame.sendFights); pcall(frame.sendMobFights, true) end)
      pcall(frame.ledgerTick)
      pcall(frame.lootTick)
      frame.vendorDirty = next(frame.history("vendors").rows) ~= nil
      -- Addons before 0.4.80 saved links that name an item's crafter.
      for _, list in ipairs({ type(chardb.bankGear) == "table" and chardb.bankGear or {}, frame.history("gearReading").rows }) do
        for i, line in ipairs(list) do if type(line) == "string" then list[i] = frame.withoutMaker(line) end end
      end
      C_Timer.After(8, function() pcall(frame.sendLedger); pcall(frame.sendLoot); pcall(frame.sendVendors) end)
      -- Two reads per tick, so a login never does them all at once. Lockouts wait for the game's own answer.
      frame.journalStart = time()
      for i, key in ipairs(frame.journalOrder) do
        if key ~= "lockoutDetail" and key ~= "collections" then frame.journalSoon(key, 15 * math.ceil(i / 2)) end
      end
      C_Timer.NewTicker(15, function()
        -- One per frame: together they would be a hitch every 15 seconds.
        local jobs = { "readGuideStep", "readStatistics", "sendLayouts", "readMeterState", "sendMobFights", "sendVendors", "readPanels", "readJournals" }
        frame.rereadHidden(0)
        pcall(frame.ledgerTick) -- counts the time since the last tick, so it is never late
        pcall(frame.lootTick)
        local i = 0
        local function step()
          i = i + 1
          local name = jobs[i]
          if not name then return end
          C_Timer.After(0, step)
          if name ~= "readStatistics" or time() >= (frame.statisticsDue or 0) then pcall(frame.timed, name, frame[name]) end
        end
        step()
      end)
    end
  elseif event == "PLAYER_REGEN_DISABLED" then
    achievementCombat = true
    pcall(frame.fightEvent, event)
  elseif event == "PLAYER_REGEN_ENABLED" then
    achievementCombat = false
    pcall(frame.fightEvent, event)
    if crafting.visit and crafting.visit.waiting then crafting.watch(crafting.visit) end
    for kind in pairs(pending) do
      pending[kind] = nil
      schedule(kind, 0.2)
    end
    schedule("stats", 0.5)
    schedule("auras", 0.5)
    schedule("pet", 0.5)
    -- A check that fell into the fight follows it.
    if frame.checkDue then C_Timer.After(2, function() if frame.checkDue then frame.checkNow(function() end) end end) end
  elseif event == "CRAFT_CLOSE" then
    if crafting.craftOpen then scheduled.recipes, pending.recipes = nil, nil end
    crafting.craftOpen = nil
  elseif event == "TRADE_SKILL_CLOSE" then
    if not crafting.closed() then crafting.window = nil; return end
    crafting.opening, crafting.window = nil, nil
    if crafting.emptyReads then crafting.emptyReads, scheduled.recipes = nil, nil end
  elseif event == "UNIT_SPELLCAST_SUCCEEDED" and arg1 == "player" then
    local _, id = ...
    if not api(issecretvalue, id) and api(crafting.used, id) then schedule("craftCooldowns", 1) end
    pcall(frame.gatherCast, id)
    pcall(frame.fightEvent, event, id)
  elseif event == "UNIT_INVENTORY_CHANGED" and arg1 == "player" then
    schedule("equip", 1)
    schedule("stats", 1)
    schedule("bags", 1)
  elseif event == "GET_ITEM_INFO_RECEIVED" then
    if containerUse.names[arg1] == false and ... == true then schedule("bags") end
    if bankOpen and containerUse.bankNames[arg1] == false and ... == true then schedule("bank") end
    if frame.vendor and frame.vendor.loading then frame.vendorSoon(0.2) end
    pcall(frame.gearHeard, arg1, ...)
  elseif event == "ITEM_DATA_LOAD_RESULT" then
    pcall(frame.gearHeard, arg1, ...)
  elseif event == "MAJOR_FACTION_RENOWN_LEVEL_CHANGED" then
    if arg1 == PVP_RANK_FACTION then schedule("pvp") end
  elseif event == "UNIT_AURA" and arg1 == "player" then
    schedule("auras", 1)
    schedule("stats", 1)
  elseif (event == "UNIT_PET" and arg1 == "player") or
    ((event == "UNIT_HAPPINESS" or event == "UNIT_LEVEL" or event == "UNIT_MAXHEALTH") and arg1 == "pet") then
    schedule("pet", 1)
    if event == "UNIT_PET" then run("combatIdentity") end
  elseif event == "LOOT_READY" or event == "LOOT_OPENED" then
    pcall(frame.lootWindow, event == "LOOT_OPENED")
  elseif event == "LOOT_CLOSED" then
    frame.window = nil
  elseif event == "MERCHANT_CLOSED" then
    if frame.moneyWindow == "vendor" then frame.moneyWindow = nil end
    frame.vendor = nil
  elseif event == "MERCHANT_UPDATE" or event == "MERCHANT_FILTER_ITEM_UPDATE" then
    frame.vendorSoon(0.2)
  elseif event == "MERCHANT_SHOW" then
    frame.moneyWindow, frame.vendor = "vendor", nil
    run("repair") -- read while the quote is available; never query from a deferred combat retry
    pcall(frame.vendorOpened)
  elseif event == "TIME_PLAYED_MSG" then
    local level = ...
    if type(arg1) == "number" and type(level) == "number" then emit("played", { totalSeconds = arg1, levelSeconds = level }) end
  elseif event == "PLAYER_DEAD" then
    emit("death", { at = time() }, true)
    pcall(recordDeath)
    pcall(frame.fightEvent, event)
  elseif event == "CHAT_MSG_MONEY" then
    local copper = ownLootMoney(arg1)
    if copper then
      emit("moneyLoot", { copper = copper, at = time() }, true)
      pcall(frame.ledgerGold, "loot", copper)
    end
  elseif event == "CHAT_MSG_SYSTEM" then
    pcall(readAuctionSaleNotice, arg1)
  elseif event == "UI_INFO_MESSAGE" then
    if isDiscoveryMessage(...) then schedule("exploration", 2) end
  elseif event == "CHAT_MSG_LOOT" then
    -- Only the player's own loot: the item link is kept, other players are skipped.
    local ok, mine, id, count, lootName = pcall(function()
      local msg = arg1
      if not isPlainString(msg) then return false end
      local sources = { { "loot", LOOT_ITEM_SELF, LOOT_ITEM_SELF_MULTIPLE },
        { "pushed", LOOT_ITEM_PUSHED_SELF, LOOT_ITEM_PUSHED_SELF_MULTIPLE },
        { "crafted", LOOT_ITEM_CREATED_SELF, LOOT_ITEM_CREATED_SELF_MULTIPLE } }
      for _, row in ipairs(sources) do
        for i = 2, 3 do
          local prefix = type(row[i]) == "string" and row[i]:match("^(.-)%%")
          if prefix and prefix ~= "" and msg:find(prefix, 1, true) == 1 then
            return row[1], itemIDFromLink(msg), tonumber(msg:match("[xX×]%s*(%d+)%D*$")) or 1, msg:match("|h%[(.-)%]|h")
          end
        end
      end
      return false
    end)
    if ok and mine and id then
      local info = (C_Item and C_Item.GetItemInfo) or GetItemInfo
      local _, _, _, _, _, _, _, _, _, _, vendor, _, _, bind = api(info, id)
      emit("loot", { id = id, name = lootName, count = count, at = time(), instance = api(GetInstanceInfo),
        origin = mine, vendor = vendor, bind = bind }, true)
      schedule("bags", 1)
    end
  elseif event == "ENCOUNTER_START" or event == "ENCOUNTER_END" then
    local name, difficulty, size, success, units = ...
    local instance, instanceType = GetInstanceInfo()
    emit("encounter", { phase = event == "ENCOUNTER_START" and "start" or "end", id = arg1, name = name,
      difficulty = difficulty, size = size, success = success == 1, at = time(), instance = instance }, true)
    -- Older helpers send current observations even when their queued encounter events are a batch behind.
    -- Carry only the encounter number and the record timestamp, never a roster or combat identity.
    if event == "ENCOUNTER_END" and (instanceType == "raid" or instanceType == "party") and type(arg1) == "number" then
      supplement("encounterEnd", {id = arg1}, time(), activeSinks())
      if success == 0 then pcall(frame.bossHealth, arg1, difficulty, units) end
    end
    if instanceType == "raid" or instanceType == "party" then pcall(frame.fightEvent, event, arg1, name, difficulty, success) end
    if event == "ENCOUNTER_END" then frame.statisticsDue = time() + 3; schedule("lockouts", 2); if RequestRaidInfo then RequestRaidInfo() end end
    if event == "ENCOUNTER_START" then
      -- A refused call can leave the log off. A boss pull is the last chance.
      combatLog.announce = true
      combatLog.update(true)
      threat = type(UnitDetailedThreatSituation) == "function" and type(arg1) == "number"
        and { id = arg1, maxPct = 0, aggroCount = 0, samples = 0, tanking = false, readAt = -math.huge } or nil
      readThreat()
    elseif threat then
      local done = threat
      threat = nil
      if done.id == arg1 and done.samples > 0 then
        emit("threat", { id = done.id, maxPct = math.floor(done.maxPct * 10 + 0.5) / 10, aggroCount = done.aggroCount,
          samples = done.samples, at = time() }, true)
      end
    end
  elseif event == "UNIT_THREAT_LIST_UPDATE" or event == "UNIT_THREAT_SITUATION_UPDATE" then
    if threat then readThreat() end
  elseif event == "BOSS_KILL" then
    frame.statisticsDue = time() + 3
    emit("bosskill", { id = arg1, name = ..., at = time(), instance = select(1, GetInstanceInfo()) }, true)
  elseif event == "TAXIMAP_OPENED" then
    local ok, captured = pcall(recordFlights)
    if ok and captured then schedule("travel") end
  elseif event == "AUCTION_HOUSE_SHOW" then
    frame.moneyWindow = "auction"
    pcall(auctionOpened)
  elseif event == "REPLICATE_ITEM_LIST_UPDATE" then
    pcall(auctionScan.update)
  elseif event == "AUCTION_HOUSE_CLOSED" then
    if frame.moneyWindow == "auction" then frame.moneyWindow = nil end
    pcall(auctionClosed)
    schedule("prices", 0.5)
  elseif event == "BIDS_UPDATED" or event == "BID_ADDED" then
    pcall(frame.readBids)
  elseif event == "OWNED_AUCTIONS_UPDATED" or event == "AUCTION_OWNED_LIST_UPDATE" then
    pcall(readOwned, event)
  elseif events[event] == "guildbank" then
    pcall(frame.guildBankEvent, event, arg1)
  elseif event == "MAIL_SHOW" or event == "MAIL_CLOSED" then
    mailboxOpen = event == "MAIL_SHOW"
    if mailboxOpen then frame.moneyWindow = "mail" elseif frame.moneyWindow == "mail" then frame.moneyWindow = nil end
  elseif event == "MAIL_INBOX_UPDATE" then
    pcall(readAuctionMail)
    schedule("mail", 1) -- one inbox read per burst of updates
  elseif event == "GOSSIP_SHOW" or event == "QUEST_GREETING" or event == "QUEST_DETAIL" then
    pcall(recordOffers, event)
  elseif event == "BANKFRAME_CLOSED" or event == "PLAYER_LOGOUT" then
    bankOpen, scheduled.bank, pending.bank = false, nil, nil
    if event == "PLAYER_LOGOUT" then
      pcall(combatLog.check)
      pcall(frame.fightEvent, event)
      -- Logout can precede the delayed cooldown read after a successful cast.
      local due = scheduled.craftCooldowns or pending.craftCooldowns or crafting.dirtyBags
      scheduled.craftCooldowns, pending.craftCooldowns = nil, nil
      if due and not scheduled.skills and not scheduled.recipes and not api(InCombatLockdown) then
        pcall(crafting.collect, true)
      end
      pcall(frame.flushOwned)
      pcall(auctionScan.logout)
      pcall(frame.gearLeave)
      pcall(frame.readJournalator, true)
      pcall(frame.readGuideStep)
      pcall(frame.readStatistics)
      frame.leaving = true
      pcall(frame.ledgerTick)
      pcall(frame.sendLedger)
      pcall(frame.sendLoot)
      pcall(frame.sendLayouts, true)
      pcall(frame.sendVendors, true)
      pcall(frame.readPanels)
    end
  else
    local kind = events[event]
    if kind then
      if event == "PLAYER_MONEY" then pcall(frame.ledgerMoney) end
      if event == "QUEST_TURNED_IN" then pcall(frame.ledgerQuest, arg1, ...) end
      if event == "PLAYER_SPECIALIZATION_CHANGED" and arg1 and arg1 ~= "player" then return end
      if event == "TRADE_SKILL_SHOW" then
        crafting.opening, crafting.craftOpen, crafting.emptyReads = true, nil, nil
        scheduled.recipes = nil -- each side tab is a new window: read it before the player moves on
      end
      if event == "CRAFT_SHOW" then crafting.craftOpen = true end
      if event == "CRAFT_UPDATE" and not crafting.craftOpen then return end
      if kind == "skills" or event == "SPELLS_CHANGED" then crafting.ready = false end
      if event == "BAG_UPDATE_DELAYED" then crafting.dirtyBags = true end
      if event == "SPELLS_CHANGED" then
        schedule("skills")
        if crafting.window then schedule("recipes", 1) end
      end
      if kind == "player" then combatLog.update() end
      if event == "TRAIT_CONFIG_UPDATED" or event == "TRAIT_TREE_CURRENCY_INFO_UPDATED" then schedule("talents") end
      if event == "BANKFRAME_OPENED" then bankOpen = true end
      if kind == "bank" and not bankOpen then return end
      if event == "BAG_UPDATE" then
        local _, bank = containerLists()
        local match = false
        for _, bag in ipairs(bank) do if arg1 == bag then match = true; break end end
        if not match then return end
      end
      -- A close can precede the next timer tick. Read mutations now, while the bank is accessible.
      -- run() retries incomplete reads and emit() deduplicates the follow-up bag notifications.
      if bankOpen and (kind == "bank" or event == "BAG_UPDATE_DELAYED") then
        bankRetries = 2
        if event ~= "BANKFRAME_OPENED" then
          run("bank")
          if kind == "bank" then return end
        end
      end
      schedule(kind, event == "ACHIEVEMENT_EARNED" and 5 or kind == "legacyChallenges" and 30 or kind == "exploration" and 2 or kind == "recipes" and (event == "TRADE_SKILL_SHOW" and 0.2 or 1) or 0.5)
      if event:find("^TRADE_SKILL_") then crafting.visited(event) end
      if event == "PLAYER_EQUIPMENT_CHANGED" then schedule("stats", 1); schedule("bags", 1) end
      if event == "CURRENCY_DISPLAY_UPDATE" then
        schedule("legacy")
        -- Bulk updates name no currency.
        if arg1 == HONOR_CURRENCY or arg1 == nil then schedule("pvp") end
      end
      if kind == "skills" then schedule("meta", 1) end
      if event == "BAG_UPDATE_COOLDOWN" or event == "HEARTHSTONE_BOUND" then schedule("travel") end
      if crafting.active and (event == "SPELL_UPDATE_COOLDOWN" or event == "BAG_UPDATE_COOLDOWN") then
        schedule("craftCooldowns", 2)
      end
      if event == "ZONE_CHANGED_NEW_AREA" then frame.rereadHidden(1); schedule("pos", 0.6); run("combatIdentity") end
      if event == "ZONE_CHANGED" or event == "ZONE_CHANGED_NEW_AREA" or event == "ZONE_CHANGED_INDOORS" then
        schedule("exploration", 2)
      end
      if kind == "macros" or kind == "spellbook" then schedule("actionbars", 1) end
      if event == "SPELLS_CHANGED" and api(UnitExists, "pet") then schedule("pet", 1) end
    end
  end
end)
frame:RegisterEvent("ADDON_LOADED")

-- Which addon had the slow frames, by the game's own count since it started. Printed for the player, never sent.
function frame.showSlow(chinese)
  local profiler, metric = C_AddOnProfiler, Enum and Enum.AddOnProfilerMetric or {}
  local function out(text) print("|cff88ccffForeverLink|r " .. text) end
  local mine = {}
  for name, row in pairs(frame.slow) do mine[#mine + 1] = { name, row.most, row.over } end
  table.sort(mine, function(a, b) return a[2] > b[2] end)
  for i = 1, #mine do mine[i] = string.format("%s %.1f ms (%d)", mine[i][1], mine[i][2], mine[i][3]) end
  out(VERSION .. (chinese and " 自己最慢的几步（括号里是超过 5 毫秒的次数）：" or " slowest steps (times over 5 ms): ")
    .. (mine[1] and table.concat(mine, ", ", 1, math.min(#mine, 6)) or "-"))
  local over, peak = metric.CountTimeOver10Ms, metric.PeakTime
  if not (profiler and over and peak and api(profiler.IsEnabled)) then
    out(chinese and "游戏没有提供其他插件的数据。" or "The game gives no numbers for other addons.")
    return
  end
  local function line(name, count, most) return string.format("%s: %d x >10 ms, max %.0f ms", name, count or 0, most or 0) end
  out(chinese and "各插件超过 10 毫秒的次数和最长一次：" or "Frames over 10 ms and the longest one, per addon:")
  local seen
  for _, row in ipairs(api(profiler.GetTopKAddOnsForMetric, over, 6) or {}) do
    if row.addOnName == ADDON_NAME then seen = true end
    print("  " .. line(row.addOnName, row.metricValue, api(profiler.GetAddOnMetric, row.addOnName, peak)))
  end
  if not seen then print("  " .. line(ADDON_NAME, api(profiler.GetAddOnMetric, ADDON_NAME, over), api(profiler.GetAddOnMetric, ADDON_NAME, peak))) end
end

SLASH_FOREVERLINK1 = "/flk"
SlashCmdList.FOREVERLINK = function(msg)
  local cmd, arg = (msg or ""):match("^(%S*)%s*(.-)$")
  local locale = GetLocale and GetLocale()
  local chinese = locale == "zhCN" or locale == "zhTW"
  if cmd == "" and ForeverLinkGuideShow and ForeverLinkDB and ForeverLinkDB.guideDone then
    if InCombatLockdown and InCombatLockdown() then return end
    ForeverLinkGuideShow()
  end
  if cmd == "guide" or cmd == "ask" or cmd == "copy" then
    local show = ForeverLinkGuideShow
    if cmd == "copy" then show = ForeverLinkCopyShow end
    if type(show) == "function" then
      show(cmd == "ask" and "questions" or (cmd == "guide" and "intro" or nil))
    else
      print(chinese and "如果安装时魔兽世界开着，请完全退出再重新启动（首次仅输入 /reload 不够）。"
        or "If WoW was open during setup, quit it completely and reopen it (/reload isn’t enough the first time).")
    end
  elseif cmd == "settings" or cmd == "options" then
    if ForeverLinkOptionsOpen then ForeverLinkOptionsOpen() end
  elseif cmd == "perf" then frame.showSlow(chinese)
  elseif cmd == "probe" then probe(true)
  elseif cmd == "sync" then frame.resend(); fullSync(); print("|cff88ccffForeverLink|r full sync sent")
  elseif cmd == "sink" and sinks[arg] then
    db.sinks[arg] = not db.sinks[arg] or nil
    print(string.format("|cff88ccffForeverLink|r sink %s %s", arg, db.sinks[arg] and "on" or "off"))
  elseif cmd == "pad" and tonumber(arg) then
    db.padLines = math.max(0, math.min(100, tonumber(arg)))
    print("|cff88ccffForeverLink|r padding lines: " .. db.padLines)
  elseif cmd == "sinks" then
    print("|cff88ccffForeverLink|r sinks: " .. table.concat(activeSinks(), ", "))
  else
    print("|cff88ccffForeverLink|r " .. VERSION .. "  /flk guide | settings | ask | copy | perf | probe | sync | sinks | pad <0-100> | sink <clog|chat|hiddenchat|frame|console>")
    print("  chat log: " .. tostring(LoggingChat and LoggingChat()) .. "  combat log: " .. tostring(combatLog.read()))
    print(chinese and "有问题欢迎反馈：GitHub 或 X @hubeiqiao"
      or "Questions or bugs? GitHub or X @hubeiqiao")
  end
end
