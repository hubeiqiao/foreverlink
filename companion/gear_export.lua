-- Prints DungeonsForeverGear's item data as JSON for the gear_upgrades tool.
-- Usage: luajit gear_export.lua <DungeonsForeverGear/Core/Data>
local D = arg[1]
local ns = {}
_G.DF_NS = ns
for _, f in ipairs({ "Data_Gear.lua", "Data_BisRank.lua", "Data_GearCls.lua" }) do
  assert(loadfile(D .. "/" .. f))("DungeonsForeverGear", ns)
end
local GD, SRC, SRCQ, CLS = ns.EnsureGearData(), ns.EnsureGearSrc(), ns.GearSrcQ or {}, ns.GearCls or {}
local function esc(s) return (tostring(s):gsub('[%c"\\]', function(c) return string.format("\\u%04x", c:byte()) end)) end
local function enc(v)
  local t = type(v)
  if t == "table" then
    local n = #v
    if n > 0 or next(v) == nil then
      local o = {}
      for i = 1, n do o[i] = enc(v[i]) end
      return "[" .. table.concat(o, ",") .. "]"
    end
    local o = {}
    for k, x in pairs(v) do o[#o + 1] = '"' .. esc(k) .. '":' .. enc(x) end
    return "{" .. table.concat(o, ",") .. "}"
  elseif t == "string" then return '"' .. esc(v) .. '"'
  elseif t == "number" or t == "boolean" then return tostring(v) end
  return "null"
end
local items = {}
for _, r in ipairs(GD.items) do
  local p = r[3]
  -- [zhName, quality, itemLevel, requiredLevel, class (2 weapon / 4 armor), subclass, slot, source, quest, classMask]
  items[tostring(r[1])] = { r[2], p % 8, math.floor(p / 8) % 256, math.floor(p / 2048) % 256,
    math.floor(p / 16777216) % 2 == 1 and 4 or 2, math.floor(p / 524288) % 32,
    ns.GearSlots[math.floor(p / 67108864) % 64 + 1], SRC[r[1]] or "", SRCQ[r[1]] or 0, CLS[r[1]] or 0 }
end
io.write(enc({ version = GD.ver, items = items, rank = ns.BisRank }))
