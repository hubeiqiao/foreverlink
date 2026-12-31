local addonName, addon = ...
local name = "ForeverLink"
local modern = Settings and Settings.RegisterCanvasLayoutCategory and Settings.RegisterAddOnCategory
if not modern and not InterfaceOptions_AddCategory then return end

local panel = CreateFrame("Frame")
panel.name = name
panel:Hide()
local t = ForeverLinkGuideText()
local metadata = (C_AddOns and C_AddOns.GetAddOnMetadata) or GetAddOnMetadata
local version = metadata and metadata(addonName, "Version")

local ui = addon.questUI
local PAD, GAP, SECTION = ui.pad, ui.gap, ui.section
local function locked()
  return InCombatLockdown and InCombatLockdown()
end

-- Register the switches with the category. Read them again on each visit,
-- since a chat link can change a setting while the panel is closed.
local switches = {}
for _, row in ipairs({
  { "combatLogEnabled", zh = "进地下城和团本自动打开战斗记录，BOSS 战会包含队友的名字和战斗数据",
    en = "Turn on combat logging in dungeons and raids. Boss fights include your group's names and combat numbers" },
  { "hintsEnabled", zh = "在聊天里提示 AI 问题和版本更新", en = "Show AI questions and update reminders in chat" },
}) do
  local setting = type(addon) == "table" and addon[row[1]]
  if setting then
    local box = ui.control("CheckButton", panel, "UICheckButtonTemplate")
    box:SetSize(32, 32)
    local function refresh(self) self:SetChecked(setting() and true or false) end
    box:SetScript("OnShow", refresh)
    box:SetScript("OnClick", function(self)
      if locked() then refresh(self); return end
      setting(self:GetChecked() and true or false)
    end)
    local text = ui.label(panel, "GameFontHighlight", 480)
    ui.wrap(text, row[t.lang], 480)
    switches[#switches + 1] = {box = box, text = text}
  end
end

local function build()
  local function label(font, value, above, gap)
    local text = ui.label(panel, font, 512)
    if above then text:SetPoint("TOPLEFT", above, "BOTTOMLEFT", 0, -gap)
    else text:SetPoint("TOPLEFT", 7, -22) end
    ui.wrap(text, value, 512)
    return text
  end

  local title = label("GameFontHighlightHuge", version and (name .. " " .. version) or name)
  local divider = panel:CreateTexture(nil, "ARTWORK")
  if ui.atlas(divider, "Options_HorizontalDivider") then
    divider:SetPoint("TOPLEFT", 7, -50)
    divider:SetSize(512, GAP)
  end
  local recording = label("GameFontHighlight", t.addon, title, SECTION)
  local helper = label("GameFontHighlight", t.helper, recording, GAP)
  local guide = ui.action(panel, 180, t.voice.button, function()
    -- Hiding the Blizzard settings frame directly from addon code taints the UI panel manager,
    -- which later blocks protected actions. Close it through Blizzard's own path instead.
    local settingsFrame = modern and SettingsPanel or InterfaceOptionsFrame
    if settingsFrame then
      if settingsFrame.Close then settingsFrame:Close(true)
      elseif HideUIPanel then HideUIPanel(settingsFrame) end
    end
    ForeverLinkGuideShow("intro")
  end)
  guide:SetPoint("TOPLEFT", helper, "BOTTOMLEFT", 0, -PAD)

  local heading = label("GameFontNormalLarge", t.voice.head, guide, SECTION)
  local body = label("GameFontHighlight", t.voice.body, heading, GAP)
  local url = ui.control("EditBox", panel, "InputBoxTemplate")
  url:SetSize(310, ui.button)
  url:SetPoint("TOPLEFT", body, "BOTTOMLEFT", GAP, -PAD)
  url:SetFontObject("GameFontHighlight")
  url:SetAutoFocus(false)
  url:SetText(t.mcp)
  url:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  url:SetScript("OnTextChanged", function(self)
    if self:GetText() ~= t.mcp then
      self:SetText(t.mcp)
      self:HighlightText()
    end
  end)
  url:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  local hint = ui.label(panel, "GameFontNormal")
  hint:SetPoint("LEFT", url, "RIGHT", PAD, 0)
  hint:SetText(t.copy)
  local above = label("GameFontHighlight", t.feedback, url, PAD)
  for i, switch in ipairs(switches) do
    local box, text = switch.box, switch.text
    box:SetPoint("TOPLEFT", above, "BOTTOMLEFT", 0, i == 1 and -SECTION or -GAP)
    text:SetPoint("LEFT", box, "RIGHT", GAP, 0)
    above = box
  end
end

panel:SetScript("OnShow", function(self)
  if locked() or self.built then return end
  build()
  self.built = true
end)

local category
if modern then
  category = Settings.RegisterCanvasLayoutCategory(panel, name)
  Settings.RegisterAddOnCategory(category)
else
  InterfaceOptions_AddCategory(panel)
end

function ForeverLinkOptionsOpen()
  if InCombatLockdown and InCombatLockdown() then
    print(t.combat)
    return
  end
  if category and Settings.OpenToCategory then
    Settings.OpenToCategory(category:GetID())
  elseif not modern and InterfaceOptionsFrame_OpenToCategory then
    -- Legacy clients need the second call to select the category.
    InterfaceOptionsFrame_OpenToCategory(panel)
    InterfaceOptionsFrame_OpenToCategory(panel)
  end
end
