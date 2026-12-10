-- First-login guide: tells the player the one step left on this PC (the
-- ForeverLink helper) until the helper has marked itself installed.
-- Helper.lua is rewritten by the helper; the copy shipped here leaves it unset.

local URL = "wowforeverlink.com/go"
local TEXT = {
  zhCN = {
    title = "ForeverLink 已开始记录",
    body = "只读，不会操作你的角色。\n在电脑上装 ForeverLink 助手，就能接上豆包、千问、Kimi、ChatGPT 等 AI。",
    copy = "Ctrl+C 复制，到浏览器打开",
    done = "知道了",
    nudge = "还差一步：在电脑上装 ForeverLink 助手 " .. URL .. "（输入 /flk guide 查看说明）",
  },
  enUS = {
    title = "ForeverLink is recording",
    body = "Read-only. It never acts on your character.\nInstall the ForeverLink helper on this PC to connect ChatGPT, Claude or any MCP assistant.",
    copy = "Press Ctrl+C, then open it in your browser",
    done = "Got it",
    nudge = "One step left: install the ForeverLink helper from " .. URL .. " (type /flk guide for details)",
  },
}
TEXT.zhTW = TEXT.zhCN

local function text()
  return TEXT[GetLocale and GetLocale()] or TEXT.enUS
end

local panel
local function build()
  local t = text()
  local ok, f = pcall(CreateFrame, "Frame", "ForeverLinkGuide", UIParent, "BasicFrameTemplateWithInset")
  if not ok then f = CreateFrame("Frame", "ForeverLinkGuide", UIParent, BackdropTemplateMixin and "BackdropTemplate" or nil) end
  f:SetSize(420, 196)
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

  local body = f:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  body:SetPoint("TOPLEFT", 20, -38)
  body:SetPoint("TOPRIGHT", -20, -38)
  body:SetJustifyH("LEFT")
  body:SetText(t.body)

  local box = CreateFrame("EditBox", nil, f, "InputBoxTemplate")
  box:SetSize(250, 24)
  box:SetPoint("TOPLEFT", body, "BOTTOMLEFT", 6, -14)
  box:SetAutoFocus(false)
  box:SetText(URL)
  box:SetScript("OnTextChanged", function(self) if self:GetText() ~= URL then self:SetText(URL); self:HighlightText() end end)
  box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus(); f:Hide() end)
  f.box = box

  local hint = f:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  hint:SetPoint("LEFT", box, "RIGHT", 10, 0)
  hint:SetPoint("RIGHT", f, "RIGHT", -20, 0)
  hint:SetJustifyH("LEFT")
  hint:SetText(t.copy)

  local button = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  button:SetSize(110, 24)
  button:SetPoint("BOTTOM", 0, 16)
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
