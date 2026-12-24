-- /flk copy: shows a plain text snapshot of the player's own character, ready to paste into any AI.
-- Addons cannot go online or reach the clipboard, so the player reads the text here and copies it.
-- It only reads: nothing is logged, saved or sent. The text never contains the character's name,
-- the realm, a guild, another player, chat or mail senders.

local _, addon = ...
addon = type(addon) == "table" and addon or {}

local LIMIT = 11800 -- characters, not bytes
local UNKNOWN_QUALITY = 1

local ZH = {
  title = "复制给 AI", hint = "不会自动发送。看完再按 %s 复制，粘贴给 AI。", unknown = "未知", sep = "、", comma = "，", colon = "：", none = "无",
  open = "这是我自己的《魔兽世界：无限》（WoW Forever）角色快照，时间 %s，由游戏插件 ForeverLink 生成。写着未知或没提到的内容是没读到，不代表没有。",
  ask = "请根据上面的数据回答我的问题：",
  character = "角色", level = "等级", race = "种族", class = "职业", faction = "阵营", zone = "位置", gold = "金币",
  money = "%d金%d银%d铜",
  gear = "身上的装备", itemLevel = "物品等级 %s", enchanted = "已附魔", enchant = "附魔 %s", noEnchant = "没附魔",
  enchantUnknown = "附魔未知", durability = "耐久 %s/%s", empty = "空的部位", nothingWorn = "没读到任何装备",
  slots = { "头", "颈", "肩", "衬衣", "胸", "腰", "腿", "脚", "手腕", "手", "戒指 1", "戒指 2", "饰品 1", "饰品 2", "背", "主手", "副手", "远程", "战袍" },
  stats = "属性和抗性", armor = "护甲", health = "生命上限", mana = "法力上限",
  meleeAP = "近战攻击强度", rangedAP = "远程攻击强度", meleeCrit = "近战暴击", rangedCrit = "远程暴击",
  hit = "近战命中加成", rangedHit = "远程命中加成", resistance = "抗性",
  attributes = { strength = "力量", agility = "敏捷", stamina = "耐力", intellect = "智力", spirit = "精神" },
  schools = { holy = "神圣", fire = "火焰", nature = "自然", frost = "冰霜", shadow = "暗影", arcane = "奥术" },
  talents = "天赋", points = "加点 %s", tree = "第 %d 系", unspent = "还有 %s 点没加", noPoints = "没读到已加的点数",
  professions = "专业技能", reputation = "声望", collapsed = "声望面板里收起的分组没有列出：%s",
  quests = "进行中的任务", quest = "任务 %s", ready = "可以交了", failed = "已失败", done = "完成",
  bags = "背包", unreadable = "有些格子没读到",
  bank = "银行", bankMissing = "没有记录。打开一次银行就有了。",
  mail = "邮箱", mailMissing = "没有记录。打开一次邮箱就有了。", mailMoney = "待收金币 %s", cod = "付款取信 %d 封，要付 %s",
  recipes = "已学配方", recipesMissing = "没有记录。每个专业窗口打开一次就有了。", recipesMissingFor = "没有记录：%s。把这个专业窗口打开一次就有了。",
  captured = "%s 记录", capturedEarlier = "之前记录，时间没有保存", more = "还有 %d 项没列出", item = "物品 %d", emptyList = "空的",
}
local EN = {
  title = "Copy for AI", hint = "Nothing is sent. Read it, press %s, then paste it into your AI.", unknown = "unknown", sep = ", ", comma = ", ", colon = ": ", none = "none",
  open = "This is a snapshot of my own WoW Forever character, taken %s by the ForeverLink addon. Anything unknown or not mentioned could not be read. It does not mean I have none.",
  ask = "Using the data above, please answer my question: ",
  character = "Character", level = "level", race = "race", class = "class", faction = "faction", zone = "Location", gold = "Gold",
  money = "%dg %ds %dc",
  gear = "Equipped gear", itemLevel = "item level %s", enchanted = "enchanted", enchant = "enchant %s", noEnchant = "no enchant",
  enchantUnknown = "enchant unknown", durability = "durability %s/%s", empty = "Empty slots", nothingWorn = "no equipped items could be read",
  slots = { "Head", "Neck", "Shoulder", "Shirt", "Chest", "Waist", "Legs", "Feet", "Wrist", "Hands", "Ring 1", "Ring 2", "Trinket 1", "Trinket 2", "Back", "Main hand", "Off hand", "Ranged", "Tabard" },
  stats = "Stats and resistances", armor = "armor", health = "max health", mana = "max mana",
  meleeAP = "melee attack power", rangedAP = "ranged attack power", meleeCrit = "melee crit", rangedCrit = "ranged crit",
  hit = "melee hit bonus", rangedHit = "ranged hit bonus", resistance = "Resistances",
  attributes = { strength = "strength", agility = "agility", stamina = "stamina", intellect = "intellect", spirit = "spirit" },
  schools = { holy = "holy", fire = "fire", nature = "nature", frost = "frost", shadow = "shadow", arcane = "arcane" },
  talents = "Talents", points = "points %s", tree = "Tree %d", unspent = "%s unspent", noPoints = "no spent points could be read",
  professions = "Professions", reputation = "Reputation", collapsed = "Collapsed in the reputation panel, so not listed: %s",
  quests = "Active quests", quest = "Quest %s", ready = "ready to turn in", failed = "failed", done = "done",
  bags = "Bags", unreadable = "some slots could not be read",
  bank = "Bank", bankMissing = "not captured. Open the bank once.",
  mail = "Mailbox", mailMissing = "not captured. Open a mailbox once.", mailMoney = "gold to collect %s", cod = "%d cash on delivery, %s to pay",
  recipes = "Known recipes", recipesMissing = "not captured. Open each profession window once.", recipesMissingFor = "not captured for %s. Open that profession window once.",
  captured = "captured %s", capturedEarlier = "captured earlier, time not saved", more = "%d more not listed", item = "item %d", emptyList = "empty",
}

local ATTRIBUTES = { "strength", "agility", "stamina", "intellect", "spirit" }
local SCHOOLS = { "holy", "fire", "nature", "frost", "shadow", "arcane" }
-- Shirt, waist, rings, trinkets and tabard: a missing enchant there is not something to fix.
local NO_ENCHANT_SLOT = { [4] = true, [6] = true, [11] = true, [12] = true, [13] = true, [14] = true, [19] = true }
local BOWS_AND_GUNS = { [2] = true, [3] = true, [18] = true } -- the ranged weapons a scope fits
local GATHERING = { [182] = true, [356] = true, [393] = true } -- herbalism, fishing, skinning: no recipe window
local GUILD_FACTION = 1168

---------------------------------------------------------------------------
-- Guards. A value the client hides or does not return becomes nil, never 0.
---------------------------------------------------------------------------
local function call(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, a, b, c, d, e = pcall(fn, ...)
  if ok then return a, b, c, d, e end
end

local function secret(value)
  if type(issecretvalue) ~= "function" then return false end
  local ok, hidden = pcall(issecretvalue, value)
  return not ok or hidden
end

local function number(value)
  if type(value) ~= "number" or secret(value) then return end
  if value == value and value > -1e15 and value < 1e15 then return value end
end

local function positive(value)
  value = number(value)
  return value and value > 0 and value or nil
end

local function length(text)
  local _, count = text:gsub("[^\128-\191]", "")
  return count
end

-- Cuts between characters, never inside one.
local function clip(text, limit)
  local count = 0
  for offset in text:gmatch("()[^\128-\191]") do
    if count == limit then return text:sub(1, offset - 1) end
    count = count + 1
  end
  return text
end

-- Plain display text: no color codes, links, icons or line breaks. Battle.net name tokens are refused.
local function plain(value, limit)
  if type(value) ~= "string" or secret(value) or value:find("|K", 1, true) then return end
  local text = value:gsub("|[TA].-|[ta]", ""):gsub("|H.-|h(.-)|h", "%1"):gsub("|c%x%x%x%x%x%x%x%x", "")
    :gsub("|cn.-:", ""):gsub("|r", ""):gsub("|n", " "):gsub("|", ""):gsub("%c+", " ")
  text = text:match("^%s*(.-)%s*$")
  if text ~= "" then return clip(text, limit or 100) end
end

local function digits(value)
  value = number(value)
  if not value then return end
  if value % 1 == 0 then return string.format("%d", value) end
  return (string.format("%.2f", value):gsub("0+$", ""):gsub("%.$", ""))
end

-- Text that contains one of the given names, as a whole word when the name is ASCII.
local function mentions(text, names)
  for _, name in ipairs(names or {}) do
    if name:find("[\128-\255]") then
      if text:find(name, 1, true) then return true end
    else
      local low, want, from = text:lower(), name:lower(), 1
      while true do
        local first, last = low:find(want, from, true)
        if not first then break end
        if not low:sub(first - 1, first - 1):find("%w") and not low:sub(last + 1, last + 1):find("%w") then return true end
        from = first + 1
      end
    end
  end
  return false
end

-- A crafter's or gift giver's line in an item tooltip, such as "<Made by Name>".
local function signature(text)
  if text:find("[<>]") then return true end
  for _, format in ipairs({ ITEM_CREATED_BY or false, ITEM_WRITTEN_BY or false, ITEM_WRAPPED_BY or false }) do
    local before, after = (plain(format) or ""):match("^(.-)%%[%d$]*s(.*)$")
    if before and #before + #after > 0 and text:sub(1, #before) == before and (after == "" or text:sub(-#after) == after) then return true end
  end
  return false
end

-- Reads what ForeverLink.lua's encoder wrote into SavedVariables.
local function decode(text)
  local at = 1
  local function quoted()
    local out = {}
    at = at + 1
    while true do
      local stop = assert(text:find('["\\]', at), "unfinished string")
      out[#out + 1] = text:sub(at, stop - 1)
      if text:sub(stop, stop) == '"' then at = stop + 1; return table.concat(out) end
      local code = text:sub(stop + 1, stop + 1)
      if code == "u" then
        out[#out + 1] = string.char(tonumber(text:sub(stop + 2, stop + 5), 16) % 256)
        at = stop + 6
      else
        out[#out + 1] = code
        at = stop + 2
      end
    end
  end
  local function value()
    local first = text:sub(at, at)
    if first == '"' then return quoted() end
    if first == "[" or first == "{" then
      local out, index, close = {}, 0, first == "[" and "]" or "}"
      at = at + 1
      while text:sub(at, at) ~= close do
        local key
        if first == "{" then key = quoted(); at = at + 1 else index = index + 1; key = index end
        out[key] = value()
        if text:sub(at, at) == "," then at = at + 1
        else assert(text:sub(at, at) == close, "unfinished list") end
      end
      at = at + 1
      return out
    end
    local word = assert(text:match("^[%w%.%+%-]+", at), "unexpected text")
    at = at + #word
    if word == "true" then return true elseif word == "false" then return false end
    return tonumber(word)
  end
  if type(text) ~= "string" then return end
  local ok, out = pcall(value)
  if ok then return out end
end

---------------------------------------------------------------------------
-- Text. data has the shapes ForeverLink.lua's collectors return, so saved data renders the same way.
---------------------------------------------------------------------------
local function render(data, lang)
  local L = lang == "zh" and ZH or EN
  local names = data.names
  local sections = {}
  local waiting = false -- an item name the client has not loaded yet

  local function when(at)
    at = number(at)
    return at and call(date, "%Y-%m-%d %H:%M", at) or L.unknown
  end
  local function known(value) return value or L.unknown end
  local function money(copper)
    copper = number(copper)
    if not copper or copper < 0 then return L.unknown end
    return string.format(L.money, math.floor(copper / 10000), math.floor(copper / 100) % 100, copper % 100)
  end
  local function private(value, limit)
    local text = plain(value, limit)
    if text and not mentions(text, names) then return text end
  end
  local function add(section) sections[#sections + 1] = section; return section end
  -- cut: which lists lose entries first when the text is too long (1 = first).
  local function list(head, items, cut, sep)
    return add({ head = head, items = items, cut = cut, sep = sep or L.sep, left = 0, lines = {} })
  end
  local function stamp(at) return at and string.format(L.captured, when(at)) or L.capturedEarlier end

  -- {id, count, name} rows to "name ×count", best quality first so grey items are cut first.
  local function stacks(rows)
    local byName, order = {}, {}
    for _, row in ipairs(rows or {}) do
      local id = type(row) == "table" and positive(row[1])
      if id then
        local cached, _, quality = call((C_Item and C_Item.GetItemInfo) or GetItemInfo, id)
        local name = plain(row[3]) or plain(cached) or plain((call(C_Item and C_Item.GetItemNameByID, id)))
          or plain(data.itemNames and data.itemNames[tostring(id)])
        if not name then name = string.format(L.item, id); waiting = true end
        local entry = byName[name]
        if not entry then
          entry = { name = name, count = 0, quality = number(quality) or UNKNOWN_QUALITY }
          byName[name], order[#order + 1] = entry, entry
        end
        local count = positive(row[2])
        entry.count = entry.count and count and entry.count + count or nil
      end
    end
    table.sort(order, function(a, b)
      if a.quality ~= b.quality then return a.quality > b.quality end
      return a.name < b.name
    end)
    local out = {}
    for i, entry in ipairs(order) do out[i] = entry.name .. " ×" .. (digits(entry.count) or "?") end
    return out
  end

  -- Character
  local p = data.player or {}
  local place = plain(p.zone)
  if place and plain(p.subzone) and plain(p.subzone) ~= place then place = place .. " / " .. plain(p.subzone) end
  add({ head = L.character, lines = {
    table.concat({ L.level .. " " .. known(digits(positive(p.level))), L.race .. " " .. known(plain(p.race)),
      L.class .. " " .. known(plain(p.class)), L.faction .. " " .. known(plain(p.faction)) }, L.comma),
    L.zone .. L.colon .. known(place),
    L.gold .. L.colon .. money(p.money),
  } })

  -- Gear
  local gear = add({ head = L.gear, lines = {} })
  if not data.equip then gear.lines[1] = L.unknown
  else
    for _, row in ipairs(data.equip.items or {}) do
      local slot, id, d = number(row[1]), positive(row[2]), row[3] or {}
      if slot and L.slots[slot] then
        local name = plain(d.displayName) or plain(d.name)
        if not name then name = id and string.format(L.item, id) or L.unknown; waiting = true end
        local parts = { name }
        local ilvl = digits(positive(d.itemLevel))
        if ilvl then parts[#parts + 1] = string.format(L.itemLevel, ilvl) end
        if positive(d.enchant) then
          local text = private(d.enchantText)
          if text and signature(text) then text = nil end
          -- The tooltip line already starts with the word, as in "Enchanted: Agility +7".
          for _, prefix in ipairs({ "附魔：", "附魔:", "Enchanted:" }) do
            if text and text:sub(1, #prefix) == prefix then text = plain(text:sub(#prefix + 1)) end
          end
          parts[#parts + 1] = text and string.format(L.enchant, text) or L.enchanted
        elseif d.enchantUnknown or secret(d.enchant) then parts[#parts + 1] = L.enchantUnknown
        elseif not NO_ENCHANT_SLOT[slot] and d.equipLoc ~= "INVTYPE_HOLDABLE"
          and (slot ~= 18 or BOWS_AND_GUNS[number(d.subclass) or 0]) then
          parts[#parts + 1] = L.noEnchant
        end
        local cur, max = digits(d.cur), digits(positive(d.max))
        if cur and max then parts[#parts + 1] = string.format(L.durability, cur, max) end
        gear.lines[#gear.lines + 1] = L.slots[slot] .. L.colon .. table.concat(parts, L.comma)
      end
    end
    if #gear.lines == 0 then gear.lines[1] = L.nothingWorn
    elseif data.equip.empty and #data.equip.empty > 0 then
      local free = {}
      for i, slot in ipairs(data.equip.empty) do free[i] = L.slots[slot] end
      gear.lines[#gear.lines + 1] = L.empty .. L.colon .. table.concat(free, L.sep)
    end
  end

  -- Stats
  local stats = add({ head = L.stats, lines = {} })
  local s = data.stats
  if not s then stats.lines[1] = L.unknown
  else
    local function row(keys, labels, values)
      local out, any = {}, false
      for i, key in ipairs(keys) do
        local shown = digits(values and values[key])
        any = any or shown ~= nil
        out[i] = labels[key] .. " " .. known(shown)
      end
      return any and table.concat(out, L.sep) or L.unknown
    end
    stats.lines[1] = row(ATTRIBUTES, L.attributes, s.attributes)
    local more = {}
    local function extra(label, value, suffix)
      if value then more[#more + 1] = label .. " " .. value .. (suffix or "") end
    end
    local function power(ap)
      if type(ap) ~= "table" then return end
      local base, pos, neg = number(ap.base), number(ap.pos), number(ap.neg)
      if base and pos and neg then return digits(base + pos + neg) end
    end
    extra(L.armor, digits(s.armor))
    extra(L.health, digits(positive(s.healthMax)))
    extra(L.mana, digits(positive(s.manaMax)))
    extra(L.meleeAP, power(s.meleeAP))
    extra(L.rangedAP, power(s.rangedAP))
    extra(L.meleeCrit, digits(s.meleeCrit), "%")
    extra(L.rangedCrit, digits(s.rangedCrit), "%")
    extra(L.hit, digits(s.hitModifier), "%")
    extra(L.rangedHit, digits(s.rangedHitModifier), "%")
    if #more > 0 then stats.lines[2] = table.concat(more, L.sep) end
    stats.lines[#stats.lines + 1] = L.resistance .. L.colon .. row(SCHOOLS, L.schools, s.resistances)
  end

  -- Talents
  local talents = add({ head = L.talents, lines = {} })
  local group
  for _, row in ipairs(data.talents and data.talents.groups or {}) do if row.group == (number(data.talents.active) or 1) then group = row end end
  if not group then talents.lines[1] = L.unknown
  else
    local points, trees, total = {}, {}, 0
    for i, tree in ipairs(group.trees or {}) do
      local spent = number(tree.points)
      points[i], total = known(digits(spent)), total + (spent or 0)
      local rows = {}
      for _, talent in ipairs(tree.talents or {}) do
        local name = plain(talent.name)
        if name then rows[#rows + 1] = name .. " " .. known(digits(talent.rank)) .. "/" .. known(digits(talent.max)) end
      end
      if #rows > 0 then trees[#trees + 1] = (plain(tree.name) or string.format(L.tree, i)) .. L.colon .. table.concat(rows, L.sep) end
    end
    local head = total > 0 and string.format(L.points, table.concat(points, "/")) or L.noPoints
    local unspent = digits(positive(data.talents.unspent))
    talents.lines[1] = head .. (unspent and L.comma .. string.format(L.unspent, unspent) or "")
    for _, line in ipairs(trees) do talents.lines[#talents.lines + 1] = line end
  end

  -- Professions. Clients without the profession API list every skill, so keep the profession groups when named.
  local skills = data.skills and data.skills.skills
  local lines, everything = {}, {}
  local groups = {}
  for _, title in ipairs({ "Professions", "Secondary Skills", "专业技能", "辅助技能", TRADE_SKILLS or false, SECONDARY_SKILLS or false }) do
    title = plain(title)
    if title then groups[title:gsub("[:：]$", "")] = true end
  end
  for _, skill in ipairs(skills or {}) do
    local name = plain(skill.name)
    if name then
      local text = name .. " " .. known(digits(skill.rank)) .. "/" .. known(digits(positive(skill.max)))
      local bonus = digits(positive(skill.bonus))
      if bonus then text = text .. " (+" .. bonus .. ")" end
      everything[#everything + 1] = text
      local kind = plain(skill.kind)
      if kind == "profession" or kind and groups[kind] then lines[#lines + 1] = text end
    end
  end
  if #lines == 0 then lines = everything end
  add({ head = L.professions, lines = { #lines > 0 and table.concat(lines, L.sep) or skills and #skills == 0 and L.none or L.unknown } })

  -- Quests
  if not data.quests then add({ head = L.quests, lines = { L.unknown } })
  else
    local rows = {}
    for _, quest in ipairs(data.quests.quests or {}) do
      local id = digits(quest.id)
      local level = digits(positive(quest.level))
      local text = (level and "[" .. level .. "] " or "") .. (private(quest.title) or string.format(L.quest, id or "?"))
      local notes = {}
      for _, objective in ipairs(quest.objectives or {}) do
        local have, need = digits(objective.have), digits(positive(objective.need))
        local progress = have and need and have .. "/" .. need
        local note = private(objective.objectiveText, 120)
        if not note then note = progress
        elseif progress and not note:find("%d+%s*/%s*%d+") then note = note .. " " .. progress end
        if note then notes[#notes + 1] = note .. (objective.done == true and " (" .. L.done .. ")" or "") end
      end
      if #notes == 0 then notes[1] = private(quest.objectiveSummary, 160) end
      if quest.failed == true then table.insert(notes, 1, L.failed)
      elseif quest.complete == true or quest.readyForTurnIn == true then table.insert(notes, 1, L.ready) end
      rows[#rows + 1] = "- " .. text .. (#notes > 0 and L.colon .. table.concat(notes, "; ") or "")
    end
    list(L.quests .. " (" .. #rows .. ")", rows, 6, "\n")
  end

  -- Bags, bank, mailbox
  if not data.bags then add({ head = L.bags, lines = { L.unknown } })
  else
    local bags = list(L.bags, stacks(data.bags.items), 5)
    if data.bags.unreadable then bags.lines[1] = L.unreadable end
  end
  if data.bank then list(L.bank .. " (" .. stamp(data.bank.at) .. ")", stacks(data.bank.items), 2)
  else add({ head = L.bank, lines = { L.bankMissing } }) end
  if data.mail then
    local rows, due, letters, cash = {}, 0, 0, 0
    for _, letter in ipairs(data.mail.mails or {}) do
      local cod = positive(letter.cod)
      if cod then letters, due = letters + 1, due + cod
      else
        cash = cash + (positive(letter.money) or 0)
        for _, item in ipairs(letter.items or {}) do rows[#rows + 1] = item end
      end
    end
    local mail = list(L.mail .. " (" .. stamp(data.mail.at) .. ")", stacks(rows), 3)
    if cash > 0 then mail.lines[#mail.lines + 1] = string.format(L.mailMoney, money(cash)) end
    if letters > 0 then mail.lines[#mail.lines + 1] = string.format(L.cod, letters, money(due)) end
  else add({ head = L.mail, lines = { L.mailMissing } }) end

  -- Reputation, furthest from neutral first. The guild's own reputation carries the guild's name.
  if not data.rep then add({ head = L.reputation, lines = { L.unknown } })
  else
    local rows, hidden, guild = {}, {}, plain(GUILD)
    for _, f in ipairs(data.rep.factions or {}) do
      local id, name, group = number(f.id), plain(f.name), plain(f.group)
      if name and id ~= GUILD_FACTION and not (guild and (group == guild or name == guild))
        and (id or name ~= data.guild) then
        local standing = number(f.standing)
        local text = name .. " " .. known(plain(f.label) or digits(standing))
        local value, low, high = number(f.value), number(f.min), number(f.max)
        if value and low and high and high > low then text = text .. " " .. digits(value - low) .. "/" .. digits(high - low) end
        rows[#rows + 1] = { text = text, weight = math.abs((standing or 4) - 4), at = #rows }
      end
    end
    table.sort(rows, function(a, b) if a.weight ~= b.weight then return a.weight > b.weight end return a.at < b.at end)
    for i, row in ipairs(rows) do rows[i] = row.text end
    local rep = list(L.reputation, #rows > 0 and rows or { L.unknown }, 4)
    for _, name in ipairs(data.rep.collapsed or {}) do
      name = plain(name)
      if name and name ~= guild and name ~= data.guild then hidden[#hidden + 1] = name end
    end
    if #hidden > 0 then rep.lines[1] = string.format(L.collapsed, table.concat(hidden, L.sep)) end
  end

  -- Recipes, for the professions the character still has
  local current, has = {}, {}
  for _, skill in ipairs(skills or {}) do
    local line = number(skill.skillLine)
    if line then current[line] = true end
  end
  local any = false
  for _, profession in ipairs(data.recipes or {}) do
    local line, name = number(profession.skillLine), plain(profession.name)
    -- Addons up to 0.4.55 could save an empty list while the window was still loading.
    if name and #(profession.recipes or {}) > 0 and not (line and next(current) and not current[line]) then
      local rows = {}
      for _, recipe in ipairs(profession.recipes or {}) do rows[#rows + 1] = plain(recipe.name) end
      list(L.recipes .. " " .. name .. " (" .. stamp(profession.at) .. ")", rows, 1)
      any, has[line or name] = true, true
    end
  end
  local missing = {}
  for _, skill in ipairs(skills or {}) do
    local line, name = number(skill.skillLine), plain(skill.name)
    if skill.kind == "profession" and name and line and not GATHERING[line] and not has[line] and not has[name] then
      missing[#missing + 1] = name
    end
  end
  if #missing > 0 then add({ head = L.recipes, lines = { string.format(L.recipesMissingFor, table.concat(missing, L.sep)) } })
  elseif not any then add({ head = L.recipes, lines = { L.recipesMissing } }) end

  local function compose()
    local out = { string.format(L.open, when(data.at)) }
    for _, section in ipairs(sections) do
      local body = {}
      if section.items and (#section.items > 0 or section.left > 0) then
        body[1] = table.concat(section.items, section.sep)
        if section.left > 0 then
          body[1] = body[1] .. (#section.items > 0 and section.sep or "") .. string.format(L.more, section.left)
        end
      elseif section.items then body[1] = #section.lines == 0 and L.emptyList or nil end
      for _, line in ipairs(section.lines) do body[#body + 1] = line end
      out[#out + 1] = "\n## " .. section.head .. "\n" .. table.concat(body, "\n")
    end
    return table.concat(out, "\n")
  end

  -- Too long: shorten recipes, then bank, mailbox, reputation, bags and quests, in rounds.
  local tail = "\n\n" .. L.ask
  local text = compose()
  local over = length(text .. tail) - LIMIT
  for _, floors in ipairs({ { 40, 80, 40, 25, 150, 25 }, { 10, 20, 10, 10, 60, 12 }, { 0, 0, 0, 0, 0, 0 } }) do
    for cut = 1, 6 do
      for _, section in ipairs(sections) do
        while over > 0 and section.cut == cut and #section.items > floors[cut] do
          if section.left == 0 then over = over + 30 end -- the "more not listed" note
          section.left = section.left + 1
          over = over - length(table.remove(section.items)) - length(section.sep)
        end
      end
    end
  end
  text = clip(compose(), LIMIT - length(tail))
  return text .. tail, waiting
end

---------------------------------------------------------------------------
-- Current state
---------------------------------------------------------------------------
local function otherNames()
  local out, seen = {}, {}
  local function keep(value)
    if type(value) == "string" and not secret(value) and value ~= "" and not seen[value]
      and value ~= UNKNOWNOBJECT and value ~= UNKNOWN then
      seen[value] = true
      out[#out + 1] = value
    end
  end
  -- The second result is a surname or a realm. Either one names a person too.
  local function both(first, second) keep(first); keep(second) end
  both(call(UnitName, "player"))
  both(call(UnitFullName, "player"))
  keep((call(GetGuildInfo, "player")))
  for i = 1, 4 do both(call(UnitName, "party" .. i)) end
  for i = 1, 40 do both(call(UnitName, "raid" .. i)) end
  return out
end

local function gather()
  local source = addon.copySource or {}
  local function read(name)
    local out = call(source[name])
    return type(out) == "table" and out or nil
  end
  local _, factionName = call(UnitFactionGroup, "player")
  local data = { at = call(time), names = otherNames(), guild = plain((call(GetGuildInfo, "player"))),
    player = { level = call(UnitLevel, "player"), race = call(UnitRace, "player"), class = call(UnitClass, "player"),
      faction = factionName, zone = call(GetRealZoneText), subzone = call(GetSubZoneText), money = call(GetMoney) },
    equip = read("equip"), stats = read("stats"), talents = read("talents"), skills = read("skills"),
    rep = read("rep"), quests = read("quests"), recipes = {} }

  if data.equip then
    -- Only a clear "nothing here" from the client counts as an empty slot.
    data.equip.empty = {}
    for slot = 1, 18 do
      if slot ~= 4 and type(GetInventoryItemID) == "function" then
        local ok, id = pcall(GetInventoryItemID, "player", slot)
        if ok and type(id) == "nil" and type((call(GetInventoryItemLink, "player", slot))) == "nil" then
          data.equip.empty[#data.equip.empty + 1] = slot
        end
      end
    end
  end

  local lists = call(source.containers)
  local size = number((call(source.slots, 0)))
  if type(lists) == "table" and size and size > 0 then
    data.bags = { items = {} }
    for _, bag in ipairs(lists) do
      for slot = 1, number((call(source.slots, bag))) or 0 do
        local ok, id, count, link = pcall(source.item, bag, slot)
        if not ok or secret(id) then data.bags.unreadable = true
        elseif positive(id) then
          -- The link names the exact item, including a random suffix.
          local name = type(link) == "string" and not secret(link) and link:match("|h%[(.-)%]|h") or nil
          data.bags.items[#data.bags.items + 1] = { id, count, name }
        end
      end
    end
  end

  local saved = type(ForeverLinkDB) == "table" and type(ForeverLinkDB.last) == "table" and ForeverLinkDB.last or {}
  local owner = call(source.owner)
  local function capture(kind)
    local entry = saved[kind]
    if type(entry) == "table" and owner and entry.owner == owner then return entry end
  end
  for _, kind in ipairs({ "bank", "mail" }) do
    local entry = capture(kind)
    local body = entry and decode(entry.body)
    if type(body) == "table" then body.at = entry.t; data[kind] = body end
  end
  local latest = capture("recipes")
  local recent = latest and type(latest.body) == "string" and latest.body:match('"profession":"(.-)"')
  local books = type(ForeverLinkCharDB) == "table" and type(ForeverLinkCharDB.recipes) == "table" and ForeverLinkCharDB.recipes or {}
  for name, book in pairs(books) do
    if type(name) == "string" and type(book) == "table" then
      data.recipes[#data.recipes + 1] = { name = name, skillLine = book.skillLine, recipes = book.recipes,
        at = name == recent and latest.t or nil }
    end
  end
  table.sort(data.recipes, function(a, b) return a.name < b.name end)
  return data
end

---------------------------------------------------------------------------
-- Window
---------------------------------------------------------------------------
local W, H = 560, 460
local window

-- Hints.lua shows its question in the same kind of window and box.
local function newWindow(name, width, height, title)
  local ok, f = pcall(CreateFrame, "Frame", name, UIParent, "BasicFrameTemplateWithInset")
  if not ok then
    f = CreateFrame("Frame", name, UIParent, BackdropTemplateMixin and "BackdropTemplate" or nil)
    if f.SetBackdrop then
      f:SetBackdrop({ bgFile = "Interface\\DialogFrame\\UI-DialogBox-Background", edgeFile = "Interface\\DialogFrame\\UI-DialogBox-Border",
        tile = true, tileSize = 32, edgeSize = 32, insets = { left = 11, right = 12, top = 12, bottom = 11 } })
    end
  end
  f:SetSize(width, height)
  f:SetPoint("CENTER", 0, 20)
  f:SetFrameStrata("DIALOG")
  f:SetToplevel(true)
  f:SetClampedToScreen(true)
  f:SetMovable(true)
  f:EnableMouse(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", f.StartMoving)
  f:SetScript("OnDragStop", f.StopMovingOrSizing)

  local heading = f:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  heading:SetPoint("TOP", 0, -6)
  heading:SetText(title)

  f.hint = f:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  f.hint:SetPoint("BOTTOMLEFT", 20, 18)
  table.insert(UISpecialFrames, name)
  return f
end

local function newBox(parent, f, width)
  local box = CreateFrame("EditBox", nil, parent)
  box:SetMultiLine(true)
  box:SetMaxLetters(0)
  box:SetAutoFocus(false)
  box:SetFontObject(ChatFontNormal)
  box:SetWidth(width)
  box:SetScript("OnTextChanged", function(self, typed)
    if typed and self.value and self:GetText() ~= self.value then
      self:SetText(self.value)
      self:HighlightText()
    end
  end)
  box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  -- A click would drop the selection, and the copy key would then copy nothing.
  box:SetScript("OnMouseUp", function(self) self:HighlightText() end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus(); f:Hide() end)
  f:SetScript("OnHide", function() box:ClearFocus() end)
  f.box = box
  return box
end
addon.newWindow, addon.newBox = newWindow, newBox

local function build(guide, title)
  local f = newWindow("ForeverLinkCopy", W, H, title)
  local made, scroll = pcall(CreateFrame, "ScrollFrame", "ForeverLinkCopyScroll", f, "UIPanelScrollFrameTemplate")
  if not made then
    scroll = CreateFrame("ScrollFrame", "ForeverLinkCopyScroll", f)
    scroll:EnableMouseWheel(true)
    scroll:SetScript("OnMouseWheel", function(self, delta)
      self:SetVerticalScroll(math.max(0, math.min(self:GetVerticalScrollRange(), self:GetVerticalScroll() - delta * 40)))
    end)
  end
  scroll:SetPoint("TOPLEFT", 18, -34)
  scroll:SetPoint("BOTTOMRIGHT", -36, 42)
  f.scroll = scroll

  scroll:SetScrollChild(newBox(scroll, f, W - 60))
  f.hint:SetText(string.format((guide.lang == "zh" and ZH or EN).hint, guide.copy:match("^%S+")))
  return f
end

local opened = 0
function ForeverLinkCopyShow()
  -- Guide.lua decides the language and the copy key.
  local guide = ForeverLinkGuideText()
  window = window or build(guide, (guide.lang == "zh" and ZH or EN).title)
  local function fill()
    local text, waiting = render(gather(), guide.lang)
    if text ~= window.box.value then
      window.box.value = text
      window.box:SetText(text)
    end
    return waiting
  end
  local waiting = fill()
  window:Show()
  window:Raise()
  window.scroll:SetVerticalScroll(0)
  window.box:SetCursorPosition(0)
  window.box:SetFocus()
  window.box:HighlightText()
  opened = opened + 1
  local visit = opened
  if waiting and C_Timer and C_Timer.After then
    -- Reading an item's name makes the client load it. Fill those names in once.
    C_Timer.After(1, function()
      if visit ~= opened or not window:IsShown() then return end
      fill()
      window.box:HighlightText()
    end)
  end
end

addon.copyText, addon.copyDecode = render, decode
