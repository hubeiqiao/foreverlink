-- Materialize the class and dungeon-set definitions Attune builds from static data.
-- The addon chunks receive only the Lua and WoW functions their builders use.
local folder, class, faction = arg[1], arg[2], arg[3]
local locale = setmetatable({}, {__index = function(_, key) return key end})
local env = {
  AttuneLang = locale,
  Attune_Data = {attunes = {}, steps = {}, quests = {}, questGivers = {}},
  ipairs = ipairs,
  pairs = pairs,
  tostring = tostring,
  table = {insert = table.insert, concat = table.concat},
  UnitClass = function() return class, class end,
  UnitFactionGroup = function() return faction end,
}
for _, file in ipairs({"AttuneClassQuests.lua", "AttuneDungeonSet.lua"}) do
  local input = io.open(folder .. "/" .. file, "r")
  if input then
    local source = input:read("*a")
    input:close()
    assert(source:byte(1) ~= 27, "Attune source must be text")
    local chunk = assert(loadstring(source, file))
    setfenv(chunk, env)
    chunk()
  end
end

local function writeRow(row, keys)
  io.write("{")
  for _, key in ipairs(keys) do
    local value = row[key]
    if type(value) == "string" then
      io.write(key, "=", string.format("%q", value), ",")
    elseif type(value) == "number" or type(value) == "boolean" then
      io.write(key, "=", tostring(value), ",")
    end
  end
  io.write("},\n")
end

local wanted = {}
for _, row in ipairs(env.Attune_Data.attunes) do
  if row.CLASS == class and (row.FACTION == faction or row.FACTION == "Both") then
    wanted[row.ID] = true
    writeRow(row, {"ID", "NAME", "GROUP", "FACTION", "CLASS"})
  end
end
for _, row in ipairs(env.Attune_Data.steps) do
  if wanted[row.ID_ATTUNE] then
    writeRow(row, {"ID_ATTUNE", "ID", "TYPE", "STEP", "LOCATION", "ID_WOWHEAD",
                   "FOLLOWS", "STAGE", "COUNT", "NORACE", "SIDE", "FOLLOW", "GATE"})
  end
end
