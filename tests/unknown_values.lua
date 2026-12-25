-- Runs addon_harness.lua many times in one process. Each run after the first of a scenario takes one client function
-- away: missing, failing, or returning values the game hides. Prints every record the untouched run did not send.
-- Usage: luajit tests/unknown_values.lua addon/ForeverLink/ForeverLink.lua shard shards scenario...
local path, shard, shards = arg[1], tonumber(arg[2]), tonumber(arg[3])
local source = assert(io.open(path)):read("*a"):gsub("%-%-[^\n]*", "")
local harness = assert(loadfile("tests/addon_harness.lua"))

-- What the addon needs to run at all, or what the harness itself drives. Taking these away tests nothing.
local machinery = { CreateFrame = true, ["C_Timer.After"] = true, ["C_Timer.NewTicker"] = true, ["C_Log.LogMessage"] = true,
  ConsoleEcho = true, issecretvalue = true, LibStub = true }
local builtin = {}
for name in pairs(_G) do builtin[name] = true end

-- A hidden value keeps its type, and any use of it is an error, as in the game.
local hiddenType = setmetatable({}, { __mode = "k" })
local function hide(value)
  local kind = type(value)
  if kind == "table" then
    local copy = {}
    for key, part in pairs(value) do copy[key] = hide(part) end
    return setmetatable(copy, getmetatable(value))
  elseif kind ~= "number" and kind ~= "string" then return value end
  local secret = newproxy(true)
  local meta = getmetatable(secret)
  local function refuse() error("attempt to use a secret value", 0) end
  meta.__index, meta.__tostring, meta.__concat, meta.__len = refuse, refuse, refuse, refuse
  hiddenType[secret] = kind
  return secret
end
local function hideAll(...)
  local out = { ... }
  for i = 1, select("#", ...) do out[i] = hide(out[i]) end
  return unpack(out, 1, select("#", ...))
end

local function run(scenario, target, mode, called, returned)
  local globals, lines, views = {}, {}, {}
  local function function_(name, fn)
    if name == "C_Log.LogMessage" and fn then return function(text) lines[#lines + 1] = text; return fn(text) end end
    if machinery[name] or type(fn) ~= "function" then return fn end
    if name == target then
      if mode == "missing" then return nil end
      if mode == "error" then return function() error("API is restricted") end end
      return function(...) return hideAll(fn(...)) end
    end
    if not called then return fn end
    return function(...)
      called(name)
      return (function(...) returned(name, ...); return ... end)(fn(...))
    end
  end
  local harnessEnv = setmetatable(globals, { __index = _G })
  local addonEnv = setmetatable({}, {
    __newindex = globals,
    __index = function(_, key)
      local value = globals[key]
      if type(key) ~= "string" or builtin[key] then return value end
      if type(value) == "table" and key:find("^C_") then
        views[value] = views[value] or setmetatable({}, { __newindex = value,
          __index = function(_, name) return function_(key .. "." .. name, value[name]) end })
        return views[value]
      end
      return function_(key, value)
    end,
  })
  globals._G, globals.arg = globals, { [0] = "tests/addon_harness.lua", path, scenario }
  globals.loadfile = function(name)
    local chunk = assert(loadfile(name))
    return setfenv(chunk, addonEnv)
  end
  globals.setfenv = function(fn) return fn end
  local out = {}
  globals.io = { write = function(...) out[#out + 1] = table.concat({ ... }) end, open = io.open, stderr = io.stderr }
  rawset(addonEnv, "_G", addonEnv)
  rawset(addonEnv, "rawget", function(t, key) if t == addonEnv then return t[key] end return rawget(t, key) end)
  rawset(addonEnv, "type", function(value) return hiddenType[value] or type(value) end)
  if mode == "hidden" or mode == "nothing hidden" then rawset(addonEnv, "issecretvalue", function(value) return hiddenType[value] ~= nil end) end
  setfenv(harness, harnessEnv)
  -- A failed harness assertion is expected here. What had been sent until then is what counts.
  local ok, err = pcall(harness)
  return lines, ok, err
end

local function records(lines)
  -- A scenario that reloads the interface starts the sequence again, so a part that is already there begins a new record.
  local parts, order = {}, {}
  for _, line in ipairs(lines) do
    local session, seq, kind, part, at, chunk = line:match("^FLK1 (%S+) (%d+) (%S+) (%d+)/%d+ (%d+) (.*)$")
    if session then
      local key = session .. seq
      if not parts[key] or parts[key].kind ~= kind or parts[key].text[tonumber(part)] then parts[key] = { kind = kind, text = {} }; order[#order + 1] = parts[key] end
      parts[key].text[tonumber(part)] = chunk
    end
  end
  return order
end

-- Returns that are numbers must differ in the harness, or reading the wrong one goes unnoticed.
local numbers = {}
local function distinct(name, ...)
  local seen, n, same = {}, 0, false
  for i = 1, select("#", ...) do
    local value = select(i, ...)
    if type(value) == "number" then n, same = n + 1, same or seen[value] or false; seen[value] = true end
  end
  if n > 1 then numbers[name] = numbers[name] or not same end
end

local done, count = {}, 0
for i = 4, #arg do
  local scenario, names, seen = arg[i], {}, {}
  local calls = {}
  local lines, ok, err = run(scenario, nil, nil, function(name)
    if not calls[name] then calls[name] = true; names[#names + 1] = name end
  end, distinct)
  assert(ok, err)
  for _, sent in ipairs({ lines, (run(scenario, nil, "nothing hidden")) }) do
    for _, record in ipairs(records(sent)) do
      local text = record.kind .. "\t" .. table.concat(record.text)
      if not seen[text] then io.write("normal\t", scenario, "\t", text, "\n") end
      seen[text] = true
    end
  end
  table.sort(names)
  for _, name in ipairs(names) do
    if not done[name] then
      done[name], count = true, count + 1
      if count % shards == shard - 1 then
        for _, mode in ipairs({ "missing", "error", "hidden" }) do
          local sent = {}
          for _, record in ipairs(records((run(scenario, name, mode)))) do
            local text = record.kind .. "\t" .. table.concat(record.text)
            if not seen[text] and not sent[text] then
              sent[text] = true
              io.write("changed\t", scenario, "\t", name, " ", mode, "\t", text, "\n")
            end
          end
          io.write("ran\t", name, " ", mode, "\n")
        end
      end
    end
  end
end
if shard == 1 then for name, ok in pairs(numbers) do io.write("numbers\t", name, "\t", tostring(ok), "\n") end end
