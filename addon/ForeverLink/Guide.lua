-- First-login guide: shows the player, as a picture, the steps left before an
-- AI assistant can read this character, until the helper marks itself
-- installed in Helper.lua (the copy shipped here leaves it unset).

local URL = "wowforeverlink.com/go"
local STEPS = {
  { icon = "Interface\\Icons\\INV_Misc_Rune_01", done = true },
  { icon = "Interface\\Icons\\INV_Gizmo_02", next = true },
  { icon = "Interface\\Icons\\Spell_Holy_MindVision" },
  { icon = "Interface\\Icons\\INV_Letter_15" },
}
local TEXT = {
  zhCN = {
    title = "ForeverLink · 还差两步",
    steps = { { "插件", "已在记录" }, { "装助手", "电脑上下载，双击" }, { "连 AI", "豆包、千问、Kimi、ChatGPT" }, { "直接问", "“我还差什么装备？”" } },
    copy = "Ctrl+C 复制",
    done = "知道了",
    nudge = "还差两步：电脑上装助手（" .. URL .. "），再在 AI 里连接。输入 /flk guide 看图示",
  },
  enUS = {
    title = "ForeverLink · two steps left",
    steps = { { "Addon", "Recording" }, { "Helper", "Download and run" }, { "Your AI", "ChatGPT, Claude, any MCP app" }, { "Ask", "“What gear am I missing?”" } },
    copy = "Ctrl+C to copy",
    done = "Got it",
    nudge = "Two steps left: install the helper (" .. URL .. "), then connect your AI. Type /flk guide to see how",
  },
}
TEXT.zhTW = TEXT.zhCN

local function text()
  return TEXT[GetLocale and GetLocale()] or TEXT.enUS
end

local WIDTH, TILE, GAP = 540, 112, 22

local panel
local function build()
  local t = text()
  local ok, f = pcall(CreateFrame, "Frame", "ForeverLinkGuide", UIParent, "BasicFrameTemplateWithInset")
  if not ok then f = CreateFrame("Frame", "ForeverLinkGuide", UIParent, BackdropTemplateMixin and "BackdropTemplate" or nil) end
  f:SetSize(WIDTH, 206)
  f:SetPoint("CENTER", 0, 120)
  f:SetFrameStrata("DIALOG")
  f:SetMovable(true)
  f:EnableMouse(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", f.StartMoving)
  f:SetScript("OnDragStop", f.StopMovingOrSizing)
  if f.SetBackdrop and not ok then
    f:SetBackdrop({ bgFile = "Interface\\DialogFrame\\UI-DialogBox-Background", edgeFile = "Interface\\DialogFrame\\UI-DialogBox-Border",
      tile = true, tileSize = 32, edgeSize = 32, insets = { left = 11, right = 12, top = 12, bottom = 11 } })
  end

  local title = f:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  title:SetPoint("TOP", 0, -6)
  title:SetText(t.title)

  -- Four tiles joined by arrows: done, next (highlighted), then the rest.
  local left = (WIDTH - (TILE * 4 + GAP * 3)) / 2
  for i, step in ipairs(STEPS) do
    local x = left + (i - 1) * (TILE + GAP)
    local icon = f:CreateTexture(nil, "ARTWORK")
    icon:SetSize(44, 44)
    icon:SetPoint("TOP", f, "TOPLEFT", x + TILE / 2, -40)
    icon:SetTexture(step.icon)
    if step.done then
      icon:SetDesaturated(true)
      icon:SetAlpha(0.6)
      local check = f:CreateTexture(nil, "OVERLAY")
      check:SetTexture("Interface\\RaidFrame\\ReadyCheck-Ready")
      check:SetSize(22, 22)
      check:SetPoint("BOTTOMRIGHT", icon, "BOTTOMRIGHT", 6, -6)
    end
    if step.next then
      local glow = f:CreateTexture(nil, "OVERLAY")
      glow:SetTexture("Interface\\Buttons\\UI-ActionButton-Border")
      glow:SetBlendMode("ADD")
      glow:SetSize(84, 84)
      glow:SetPoint("CENTER", icon, "CENTER")
    end
    local name = f:CreateFontString(nil, "OVERLAY", step.next and "GameFontHighlight" or "GameFontNormal")
    name:SetPoint("TOP", icon, "BOTTOM", 0, -8)
    name:SetText(t.steps[i][1])
    local detail = f:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
    detail:SetPoint("TOP", name, "BOTTOM", 0, -4)
    detail:SetWidth(TILE)
    detail:SetText(t.steps[i][2])
    if i < #STEPS then
      local arrow = f:CreateTexture(nil, "ARTWORK")
      arrow:SetTexture("Interface\\ChatFrame\\ChatFrameExpandArrow")
      arrow:SetSize(16, 16)
      arrow:SetPoint("CENTER", f, "TOPLEFT", x + TILE + GAP / 2, -62)
    end
  end

  local box = CreateFrame("EditBox", nil, f, "InputBoxTemplate")
  box:SetSize(210, 24)
  box:SetPoint("BOTTOMLEFT", 32, 22)
  box:SetAutoFocus(false)
  box:SetText(URL)
  box:SetScript("OnTextChanged", function(self) if self:GetText() ~= URL then self:SetText(URL); self:HighlightText() end end)
  box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus(); f:Hide() end)
  f.box = box

  local hint = f:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  hint:SetPoint("LEFT", box, "RIGHT", 10, 0)
  hint:SetText(t.copy)

  local button = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  button:SetSize(110, 24)
  button:SetPoint("BOTTOMRIGHT", -24, 22)
  button:SetText(t.done)
  button:SetScript("OnClick", function()
    ForeverLinkDB = ForeverLinkDB or {}
    ForeverLinkDB.guideSeen = true
    f:Hide()
  end)

  -- Escape closes it for this session only; the button is what counts as read.
  table.insert(UISpecialFrames, "ForeverLinkGuide")
  return f
end

local function show()
  panel = panel or build()
  panel:Show()
  panel.box:SetFocus()
end
ForeverLinkGuideShow = show

local watcher = CreateFrame("Frame")
watcher:RegisterEvent("PLAYER_ENTERING_WORLD")
watcher:SetScript("OnEvent", function(_, _, isLogin)
  if isLogin == false then return end
  watcher:UnregisterEvent("PLAYER_ENTERING_WORLD")
  if ForeverLinkHelper and ForeverLinkHelper.installed then return end
  if ForeverLinkDB and ForeverLinkDB.guideSeen then
    print("|cff88ccffForeverLink|r " .. text().nudge)
  else
    C_Timer.After(4, show)
  end
end)
