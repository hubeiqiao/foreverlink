-- Runs addon/ForeverLink/Guide.lua against stubbed WoW UI APIs.
-- Usage: luajit tests/guide_harness.lua <Guide.lua> <locale> <state>
-- State: new | cn | cnhelper | seen | oldseen | mac | helper | helperdone | reload | helperreload | unsaved | unsavedhelper
local path, locale, state = arg[1], arg[2] or "enUS", arg[3] or "new"
local printed, shown, timers = {}, {}, {}
local fallback = state == "fallback"
C_Texture = { GetAtlasInfo = function(key) if not fallback then return {name = key} end end }
function SetPortraitTexture(texture, unit) texture.unit = unit end
local function frame(name)
  local f = { scripts = {}, events = {}, text = "", children = {} }
  setmetatable(f, { __index = function(_, k) if k:match("^[A-Z]") then return function() end end end })
  function f:RegisterEvent(e) self.events[e] = true end
  function f:UnregisterEvent(e) self.events[e] = nil end
  function f:SetScript(k, fn) self.scripts[k] = fn end
  function f:SetText(t) self.text = t end
  function f:GetStringHeight()
    if self.text == "" then return 0 end
    local size = self.font == "QuestTitleFont" and 18 or (locale == "enUS" and 13 or 14)
    local lines = 0
    for line in (self.text .. "\n"):gmatch("(.-)\n") do
      local pixels = 0
      for c in line:gmatch("[^\128-\191]") do pixels = pixels + (c:byte() < 128 and size * 0.55 or size) end
      lines = lines + math.max(1, math.ceil(pixels / (self.width or 512)))
    end
    return lines * size
  end
  function f:SetAtlas(key) assert(not fallback); self.atlas = key end
  function f:SetColorTexture(...) self.color = {...} end
  function f:SetFontObject(font) self.font = font end
  function f:GetFont() return "fixture", 16, "" end
  function f:SetFont(_, size) self.size = size end
  function f:GetUnboundedStringWidth() return self.text == "" and 0 or 212 end
  function f:SetWidth(width) self.width = width end
  function f:GetText() return self.text end
  function f:SetPoint(_, x, y, relativeX, relativeY)
    self.x, self.y = relativeX or x, relativeY or y
  end
  function f:SetSize(width, height) self.width, self.height = width, height end
  function f:SetScale(scale) self.scale = scale end
  function f:SetHeight(height) self.height = height end
  function f:SetShown(visible) self.visible = visible end
  function f:LockHighlight() self.highlighted = true end
  function f:UnlockHighlight() self.highlighted = false end
  function f:SetTexture(texture) self.texture = texture end
  function f:Show() shown[#shown + 1] = name or "?" end
  function f:CreateFontString(_, _, font)
    local label = frame()
    label.font = font
    table.insert(self.children, label)
    return label
  end
  function f:CreateTexture() return frame() end
  if name then _G[name] = f end
  return f
end
function CreateFrame(kind, name, parent, template)
  if fallback and template and template ~= "BasicFrameTemplateWithInset" then error("absent template") end
  local f = frame(name)
  f.template = template
  if template == "ButtonFrameTemplate" then
    f.TitleContainer = {}
    f.PortraitContainer = {portrait = frame()}
    function f:SetPortraitToUnit(unit) SetPortraitTexture(self.PortraitContainer.portrait, unit) end
    function f:SetTitle(value) self.title = value end
  end
  f.kind = kind
  if parent and parent.children then table.insert(parent.children, f) end
  return f
end
UIParent, UISpecialFrames = {}, {}
function GetLocale() return locale end
function print(s) printed[#printed + 1] = s end
C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
if state == "seen" or state == "helperdone" then ForeverLinkDB = { guideDone = true } end
if state == "oldseen" then ForeverLinkDB = { guideSeen = true } end
if state == "unsaved" or state == "unsavedhelper" then ForeverLinkUnsaved = true end
if state == "mac" then function IsMacClient() return true end end
if state == "helper" or state == "helperdone" or state == "helperreload" or state == "unsavedhelper" or state == "cnhelper" then ForeverLinkHelper = { installed = true } end
local watcher
local real = CreateFrame
function CreateFrame(kind, name, ...) local f = real(kind, name, ...); watcher = watcher or f; return f end
local addon = { china = state:match("^cn") ~= nil }
function addon.hintsEnabled(value)
  if value ~= nil then ForeverLinkDB.hintsOff = not value or nil end
  return not ForeverLinkDB.hintsOff
end
assert(loadfile(path))("ForeverLink", addon)
assert(watcher.events.PLAYER_ENTERING_WORLD, "guide does not watch login")
local api = arg[4]
if state == "oldguide" or state == "oldmarker" then
  dofile(api)
  assert(ForeverLinkGuideText().installed)
  if state == "oldguide" then
    assert(ForeverLinkHelper.latestHelper == "1.2.4")
    ForeverLinkGuideShow()
    assert(ForeverLinkGuide.page == 4)
  else
    ForeverLinkDB = {guideDone = true}
    watcher.scripts.OnEvent(watcher, "PLAYER_ENTERING_WORLD", true)
    for _, fn in ipairs(timers) do fn() end
    assert(#printed == 0 and not ForeverLinkGuide)
    ForeverLinkGuideShow()
    assert(ForeverLinkHome.client.text:find("0%.") == nil)
    assert(not ForeverLinkHome.update.visible)
  end
  return
end
if api == "skin" then
  assert(not ForeverLinkGuide and not ForeverLinkHome)
  function UIParent:GetHeight() return 384 end
  ForeverLinkGuideShow("intro")
  local g = ForeverLinkGuide
  assert(g.template == (fallback and "BasicFrameTemplateWithInset" or "ButtonFrameTemplate"))
  assert(g.head.font == "QuestTitleFont" and g.body.font == "QuestFont")
  assert(not g.scale and g.height <= 384 and not g.scripts.OnUpdate)
  assert(g.next.height == 22 and g.next.y == 4)
  if fallback then
    assert(g.paper.color and not g.paper.atlas)
  else
    assert(g.title and g.PortraitContainer.portrait.unit == "player" and g.paper.atlas == "QuestBG-Parchment")
  end
  g.body.GetUnboundedStringWidth = function() return 530 end
  g.next.scripts.OnClick()
  assert(g.body.width < 512 and not g.body.size, "balance the last line without resizing text")
  assert(g.box.visible and g.box.text == "wowforeverlink.com/go")
  assert(g.content.height > g.height - 90, "the page scrolls instead of shrinking text")
  function UIParent:GetHeight() return 900 end
  g:Render()
  assert(g.height == g.content.height + 90, "the page grows with its contents")
  io.write("verified\n")
  return
end
if api == "status" then
  local zh = locale == "zhCN"
  local combat = state == "combat"
  function InCombatLockdown() return combat end
  function IsInInstance() return state == "instance" end
  function IsMacClient() return zh end
  function GetAddOnMetadata() return "0.9.99" end
  function UIParent:GetWidth() return 640 end
  function UIParent:GetHeight() return 384 end
  local character = zh and "测试测试测试测试测试测试" or "WWWWWWWWWWWW"
  function UnitName(unit) assert(unit == "player"); return character end
  local saved = {guideDone = true, guideClient = true, hintsOff = state == "disabled", retained = 42, nudged = true}
  ForeverLinkDB = saved
  if state == "legacy" then
    ForeverLinkHelper = {installed = true}
  elseif state == "addonupdated" then saved.helperSeen = 3
  elseif state ~= "missing" then
    ForeverLinkHelper = {installed = true, helper = "1.9.2"}
    if state == "addononly" then ForeverLinkHelper.latestAddon = "0.10.1"
    elseif state == "helperonly" then ForeverLinkHelper.latestHelper = "1.10.0"
    elseif state == "equal" then
      ForeverLinkHelper.latestHelper, ForeverLinkHelper.latestAddon = "1.9.2", "0.9.9"
    elseif state ~= "status" then
      ForeverLinkHelper.latestHelper, ForeverLinkHelper.latestAddon = "1.10.0", "0.10.0"
    end
  end
  local function login()
    timers = {}
    watcher.scripts.OnEvent(watcher, "PLAYER_ENTERING_WORLD", true)
    for _, fn in ipairs(timers) do fn() end
  end
  if state == "delayed" then
    saved.guideDone = nil
    watcher.scripts.OnEvent(watcher, "PLAYER_ENTERING_WORLD", true)
    combat = true
    for _, fn in ipairs(timers) do fn() end
    assert(not ForeverLinkGuide and not ForeverLinkHome and #printed == 0)
    io.write("verified\n")
    return
  end
  login()
  assert(not ForeverLinkGuide and not ForeverLinkHome and saved.guideDone and saved.retained == 42)
  assert(ForeverLinkDB == saved and saved.guideClient)
  if combat or state == "instance" or state == "disabled" then assert(#printed == 0) end
  if state == "updates" then
    assert(#printed == 1 and printed[1]:find("1.10.0", 1, true) and printed[1]:find("0.10.0", 1, true))
    login()
    assert(#printed == 1)
    ForeverLinkHelper.latestAddon = "0.10.1"
    login()
    assert(#printed == 2 and printed[2]:find("0.10.1", 1, true) and not printed[2]:find("1.10.0", 1, true))
  end
  if state == "status" then
    assert(#printed == 1 and printed[1]:find("/flk"))
    login()
    assert(#printed == 1)
  end
  SlashCmdList, time = {}, os.time
  assert(loadfile(path:match("^(.*[/])") .. "ForeverLink.lua"))("ForeverLink")
  SlashCmdList.FOREVERLINK("")
  if combat then
    assert(not ForeverLinkHome)
    combat = false
    SlashCmdList.FOREVERLINK("")
  end
  local home = assert(ForeverLinkHome, "completed guide should open status")
  assert(not ForeverLinkGuide and not home.scripts.OnUpdate)
  assert(not home.scale and home.height <= UIParent:GetHeight() and home.width <= UIParent:GetWidth())
  assert(not home.character.size and home.character.font == "GameFontNormalLarge")
  assert(home.character.text == character and home.addon.text:find("0.9.99", 1, true))
  assert(state == "addonupdated" or home.detail.text:find("ForeverLink Pairing", 1, true))
  if state == "legacy" then
    assert(home.client.text == (zh and "客户端已安装" or "Helper installed"))
  elseif state == "addonupdated" then
    -- The update emptied Helper.lua. Two logins say how to check, the third says that it is gone.
    assert(ForeverLinkGuideText().installed)
    assert(home.head.text:find("/reload", 1, true) and not home.client.text:find(zh and "未检测到" or "Not detected"))
    login()
    assert(ForeverLinkGuideText().installed)
    login()
    assert(not ForeverLinkGuideText().installed)
    ForeverLinkHelper = {installed = true, helper = "1.9.2"}
    watcher.scripts.OnEvent(watcher, "PLAYER_ENTERING_WORLD", false)
    ForeverLinkHelper = nil
    assert(ForeverLinkGuideText().installed)
  elseif state == "missing" then
    assert(home.client.text:find(zh and "未检测到" or "Not detected"))
  else
    assert(home.client.text:find("1.9.2", 1, true))
  end
  if state == "updates" then
    assert(home.update.text:find(zh and "点「更新」" or "Click Update", 1, true))
    assert(not home.update.text:find(zh and "怎么更新" or "How to update", 1, true))
    assert(home.update.visible and home.update.text:find("1.10.0", 1, true))
    assert(home.addonUpdate.visible and home.addonUpdate.text:find("0.10.1", 1, true) and home.addonUpdate.text:find("CurseForge"))
    assert(-home.addonUpdate.y == -home.update.y + home.update:GetStringHeight() + 5)
  elseif state == "addononly" or state == "helperonly" then
    assert(home.addonUpdate.visible == (state == "addononly"))
    assert(home.update.visible == (state == "helperonly"))
    local notice = home.update.visible and home.update or home.addonUpdate
    assert(notice.text:lower():find(zh and "退出游戏" or "quit wow"))
  elseif state == "equal" or state == "status" then
    assert(not home.update.visible)
  end
  for _, key in ipairs({"character", "addon", "client", "detail", "update", "addonUpdate", "guide", "ask", "reminders", "settings"}) do
    io.write(key, "\t", home[key].text:gsub("\n","\\n"), "\n")
  end
  local opened
  function ForeverLinkOptionsOpen() opened = true end
  home.settings.scripts.OnClick()
  assert(opened)
  local before = saved.hintsOff
  home.reminders.scripts.OnClick(home.reminders)
  assert(not saved.hintsOff == not not before)
  home.ask.scripts.OnClick()
  assert(ForeverLinkGuide.page == 8)
  home.guide.scripts.OnClick()
  assert(ForeverLinkGuide.page == 1)
  SlashCmdList.FOREVERLINK("guide")
  assert(ForeverLinkGuide.page == 1)
  io.write("verified\n")
  return
end
if api then
  local panel, opens, registrations = nil, 0, 0
  local settingsFrame = { Hide = function() error("addon code must not hide the settings frame directly") end }
  if api == "modern" then
    settingsFrame.Close = function(self, skip) assert(skip == true); self.hidden = true end
  else
    function HideUIPanel(f) f.hidden = true end
  end
  local function metadata(name, key)
    assert(name == "ForeverLink" and key == "Version")
    return "9.8-test"
  end
  if api == "modern" then
    local category = { GetID = function() return 42 end }
    SettingsPanel = settingsFrame
    C_AddOns = { GetAddOnMetadata = metadata }
    Settings = {
      RegisterCanvasLayoutCategory = function(f, name)
        assert(name == "ForeverLink")
        panel = f
        return category
      end,
      RegisterAddOnCategory = function(c)
        assert(c == category)
        registrations = registrations + 1
      end,
      OpenToCategory = function(id)
        assert(id == 42)
        opens = opens + 1
      end,
    }
    function InterfaceOptions_AddCategory() error("modern API should take precedence") end
  elseif api == "legacy" then
    Settings = {}
    InterfaceOptionsFrame, GetAddOnMetadata = settingsFrame, metadata
    function InterfaceOptions_AddCategory(f)
      assert(f.name == "ForeverLink")
      panel = f
      registrations = registrations + 1
    end
    function InterfaceOptionsFrame_OpenToCategory(f)
      assert(f == panel)
      opens = opens + 1
    end
  end
  local dir = path:match("^(.*[/])")
  SlashCmdList, time = {}, os.time
  assert(loadfile(dir .. "ForeverLink.lua"))("ForeverLink")
  assert(loadfile(dir .. "Options.lua"))("ForeverLink", addon)
  SlashCmdList.FOREVERLINK("settings")
  SlashCmdList.FOREVERLINK("options")
  assert(opens == ({ modern = 2, legacy = 4, none = 0 })[api])
  function InCombatLockdown() return true end
  local before = #printed
  SlashCmdList.FOREVERLINK("settings")
  assert(opens == ({ modern = 2, legacy = 4, none = 0 })[api], "settings must not open in combat")
  if api ~= "none" then assert(#printed == before + 1, "combat refusal should explain itself") end
  InCombatLockdown = nil
  SlashCmdList.FOREVERLINK("")
  assert(printed[#printed - 2]:find("/flk guide | settings", 1, true))
  if api == "none" then return end
  assert(panel and registrations == 1)
  assert(not panel.built and not panel.scripts.OnUpdate)
  panel.scripts.OnShow(panel)
  local count = #panel.children
  panel.scripts.OnShow(panel)
  assert(panel.built and count == #panel.children, "settings should only be built once")
  for _, child in ipairs(panel.children) do
    io.write(child.text, "\n")
    if child.kind == "Button" then
      ForeverLinkGuideShow = function()
        assert(settingsFrame.hidden, "settings should hide before opening the guide")
        io.write("guide opened\n")
      end
      child.scripts.OnClick(child)
    elseif child.kind == "EditBox" then
      local selected
      child.HighlightText = function() selected = true end
      child.scripts.OnEditFocusGained(child)
      assert(selected, "focusing the URL should select it")
      child:SetText("replacement")
      child.scripts.OnTextChanged(child)
      assert(child:GetText() == "https://mcp.wowforeverlink.com/mcp")
    end
  end
  return
end
watcher.scripts.OnEvent(watcher, "PLAYER_ENTERING_WORLD", state ~= "reload" and state ~= "helperreload")
for _, fn in ipairs(timers) do fn() end
io.write("shown=", #shown, " printed=", #printed, "\n")
for _, line in ipairs(printed) do io.write(line, "\n") end
local guide = _G.ForeverLinkGuide
if guide then
  io.write("page=", tostring(guide.page), "\n")
  assert(type(ForeverLinkGuideShow) == "function")
  local function capture()
    local id
    if guide.page == 1 then
      assert(guide.scene.visible and guide.example.visible and not guide.art.visible)
      assert(guide.example.text:find("@ForeverLink", 1, true))
      id = "intro-" .. ForeverLinkGuideText().lang
    else
      assert(not guide.scene.visible and not guide.example.visible and guide.art.visible)
      id = assert(guide.art.texture:match("([^\\]+)$"))
    end
    local copy = guide.box.visible and guide.box:GetText() or ""
    assert(guide.box.visible == (rawget(guide.box, "value") ~= nil))
    assert(guide.hint.visible == guide.box.visible)
    if guide.box.visible then
      assert(copy == guide.box.value)
      local selected
      guide.box.HighlightText = function() selected = true end
      guide.box.scripts.OnEditFocusGained(guide.box)
      assert(selected, "focusing the copy box should select its text")
    end
    local paragraphs, last = {}, nil
    for _, label in ipairs(guide.paragraphs) do
      if label.visible then
        if last then assert(-label.y == -last.y + last:GetStringHeight() + 10) end
        table.insert(paragraphs, label.text)
        last = label
      end
    end
    io.write("body\t", id, "\t", copy, "\t", table.concat(paragraphs, "\\n"), "\n")
    io.write("head=", guide.head.text, "\n")
    if guide.art.visible then assert(-guide.body.y == -guide.art.y + guide.art.height + 10) end
    local bottom = -last.y + last:GetStringHeight()
    local after = guide.box.visible and -guide.box.y or guide.content.height
    assert(after >= bottom + 5 and not guide.scale)
    if guide.box.visible then assert(after + guide.box.height + 10 == guide.content.height) end
    io.write("layout\t", guide.height, "\t", guide.content.height, "\t", bottom, "\t", after, "\n")
  end
  if guide.page == 1 then
    local combat, reloads = true, 0
    function InCombatLockdown() return combat end
    function ReloadUI() reloads = reloads + 1 end
    io.write("client=", guide.client.visible and guide.client.text or "", " next=", guide.next.text, "\n")
    if ForeverLinkUnsaved then
      local before = #printed
      guide.client.scripts.OnClick()
      assert(reloads == 0 and #printed == before + 1, "saving waits until combat ends and says so")
      combat = false
      guide.client.scripts.OnClick()
      assert(reloads == 1 and ForeverLinkDB.guideClient == "resume")
      -- The game now has a file. The same guide continues at "add it in your AI", once.
      ForeverLinkUnsaved = false
      guide.page = nil
      timers = {}
      watcher.scripts.OnEvent(watcher, "PLAYER_ENTERING_WORLD", false)
      for _, fn in ipairs(timers) do fn() end
      assert(guide.page == 4 and ForeverLinkDB.guideClient == true)
      timers = {}
      watcher.scripts.OnEvent(watcher, "PLAYER_ENTERING_WORLD", false)
      assert(#timers == (ForeverLinkHelper and 1 or 0), "later reloads stay quiet")
      ForeverLinkUnsaved, ForeverLinkDB.guideClient = true, nil
    else
      guide.client.scripts.OnClick()
      assert(guide.page == 1, "no guide navigation in combat")
      combat = false
      guide.client.scripts.OnClick()
      assert(reloads == 0 and guide.page == 4 and ForeverLinkDB.guideClient == true, "an earlier save needs no reload")
      ForeverLinkDB.guideClient = nil
    end
    InCombatLockdown = nil
    guide.page = 1
    guide:Render()
  end
  local first, last = guide.page, 10
  assert(guide.progress.text == first .. " / " .. last)
  local selections = {}
  for page = first, last do
    assert(guide.page == page)
    if page == 2 and state == "mac" then
      assert(guide.box.value == "wowforeverlink.com/go" and guide.fallback.visible)
      guide.fallback.scripts.OnClick()
      assert(guide.art.texture:find("terminal-", 1, true), "show how to open Terminal only on the fallback")
      io.write("head2=", guide.head.text, " copy2=", tostring(rawget(guide.box, "value")), "\n")
      guide.next.scripts.OnClick()
      assert(guide.art.texture:find("command-", 1, true), "the Mac fallback picture must show the command")
      io.write("fallback= ", guide.box.value, "\n")
      guide.prev.scripts.OnClick()
      guide.fallback.scripts.OnClick()
      assert(guide.box.value == "wowforeverlink.com/go")
    end
    if page == 2 then
      io.write("head2=", guide.head.text, " copy2=", tostring(rawget(guide.box, "value")), "\n")
    end
    local otherAssistant = rawget(guide, "otherAssistant")
    if otherAssistant and otherAssistant.visible then
      assert(guide.tabs[1].visible)
      io.write("otherAssistant=", otherAssistant.text, "\n")
    end
    if guide.tabs[1].visible then
      assert(guide.tabs[1].highlighted, "each page starts on its first tab")
      for _, tab in ipairs(guide.tabs) do
        if tab.visible then
          assert(tab.y - tab.height > guide.art.y, "tab overlaps artwork")
          tab.scripts.OnClick()
          assert(tab.highlighted)
          io.write("tab\t", guide.head.text, "\t", tab.text, "\t", tab.x, "\t", tab.y, "\t", tab.width, "\n")
          capture()
          selections[page] = tab.text
        end
      end
      -- Use different saved tab indices even when both pages have four tabs.
      if page == 4 then
        guide.tabs[2].scripts.OnClick()
        selections[page] = guide.tabs[2].text
      end
    else
      capture()
    end
    if page < last then guide.next.scripts.OnClick() end
  end
  for page = last - 1, first, -1 do
    guide.prev.scripts.OnClick()
    local selected
    for _, tab in ipairs(guide.tabs) do
      if tab.visible and tab.highlighted then
        assert(not selected, "only one tab should be selected")
        selected = tab.text
      end
    end
    assert(selected == selections[page], "revisiting a page should restore its own selected tab")
  end
  for _ = first, last do guide.next.scripts.OnClick() end
  io.write("done=", tostring(ForeverLinkDB and ForeverLinkDB.guideDone), "\n")
end
