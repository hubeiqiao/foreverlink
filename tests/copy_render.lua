-- Prints the text /flk copy would show, from saved data instead of a running game.
-- Usage: luajit tests/copy_render.lua <SavedVariables/ForeverLink.lua> [<character SavedVariables/ForeverLink.lua>] [zh|en]
-- The first file is the account's (ForeverLinkDB), the optional second is the character's (ForeverLinkCharDB, for recipes).
-- Saved data has no empty slots, no item names for most bank items and unlocalized class and race names.
local root = arg[0]:match("^(.*)tests[/\\][^/\\]+$") or ""
local lang, files = "zh", {}
for _, value in ipairs(arg) do
  if value == "zh" or value == "en" then lang = value else files[#files + 1] = value end
end
if not files[1] then
  io.stderr:write("Usage: luajit tests/copy_render.lua <account ForeverLink.lua> [<character ForeverLink.lua>] [zh|en]\n")
  os.exit(2)
end

-- SavedVariables files only assign tables. Run them without access to anything.
local saved = {}
for _, path in ipairs(files) do setfenv(assert(loadfile(path)), saved)() end
local last = assert(saved.ForeverLinkDB and saved.ForeverLinkDB.last, "no ForeverLinkDB.last in this file")

local addon = {}
date = os.date
assert(loadfile(root .. "addon/ForeverLink/Copy.lua"))("ForeverLink", addon)

local owner = last.player and last.player.owner
local function read(kind)
  local entry = last[kind]
  if entry and entry.owner == owner then
    local body = addon.copyDecode(entry.body)
    if type(body) == "table" then body.at = entry.t; return body end
  end
end
local data = { at = last.player and last.player.t, names = { (owner or ""):match("^([^%-]+)") }, recipes = {}, itemNames = {} }
for _, kind in ipairs({ "player", "equip", "stats", "talents", "skills", "rep", "quests", "bags", "bank", "mail" }) do
  data[kind] = read(kind)
end
for id, name in pairs(data.bags and data.bags.itemNames or {}) do data.itemNames[id] = name end
for _, part in ipairs({ data.bags or {}, data.bank or {} }) do
  for _, row in ipairs(part.gear or {}) do
    if row[3] then data.itemNames[tostring(row[1])] = data.itemNames[tostring(row[1])] or row[3].name end
  end
end
local recent = last.recipes and last.recipes.owner == owner and last.recipes.body:match('"profession":"(.-)"')
for name, book in pairs(saved.ForeverLinkCharDB and saved.ForeverLinkCharDB.recipes or {}) do
  data.recipes[#data.recipes + 1] = { name = name, skillLine = book.skillLine, recipes = book.recipes,
    at = name == recent and last.recipes.t or nil }
end
table.sort(data.recipes, function(a, b) return a.name < b.name end)
io.write((addon.copyText(data, lang)), "\n")
