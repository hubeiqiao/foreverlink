-- In-game setup guide: one page per step, each with a picture, so a player who
-- has never used an AI assistant can follow it. Shown at login until finished.
-- Helper.lua is rewritten by the ForeverLink helper; the copy shipped here leaves
-- it unset. With the helper installed, the guide starts at "connect your AI".

local SITE = "wowforeverlink.com/go"
local MCP = "https://mcp.wowforeverlink.com/mcp"
local ISSUES = "https://github.com/hubeiqiao/foreverlink/issues"
local MEDIA = "Interface\\AddOns\\ForeverLink\\Media\\"
local CHECK = "|TInterface\\RaidFrame\\ReadyCheck-Ready:14|t "
local KIMI = "把远程 MCP 服务器 " .. MCP .. " 做成个人插件。id 用 foreverlink，显示名称用 ForeverLink。服务器使用标准 MCP OAuth 登录，不要设置 token 或 header。验证通过后，把它注册到我的个人插件市场。"

local TEXT = {
  zh = {
    lang = "zh", title = "ForeverLink 新手教程", prev = "上一步", next = "下一步", finish = "完成", copy = "Ctrl+C 复制",
    addon = "插件已装好，正在记录", helper = "助手已装好",
    nudge = "继续设置：安装助手（" .. SITE .. "），再在 AI 里连接。输入 /flk guide 看图文教程",
    pages = {
      { id = "intro", head = "让 AI 读懂你的角色",
        body = "游戏插件已经装好。再在电脑上装一个小助手，把角色交给豆包、ChatGPT 这些 AI，就能问自己的角色数据。只读，不碰账号密码，改不了游戏里任何东西。大约 5 分钟。" },
      { id = "download", head = "第 1 步：在电脑上下载助手",
        body = "插件不能联网，要靠免费开源的小助手。按 Ctrl+C 复制下面的地址，全屏时按 Alt+Tab 切出去，在浏览器打开，点「下载 ForeverLinkSetup.exe」，再回来点「下一步」。", copy = SITE },
      { id = "install", head = "第 2 步：双击安装",
        body = "只用官网或 GitHub 的文件。双击后若出现 Windows 提示，点「更多信息」，确认是 ForeverLinkSetup.exe，再点「仍要运行」。「ForeverLink 配对」页打开后，完全退出并重开魔兽世界，从第 3 步继续。" },
      { id = "approve", head = "第 3 步：在浏览器里批准",
        body = "在「ForeverLink 配对」页核对角色，点「批准并关联此浏览器」，再点「确认关联」，回游戏点「下一步」。豆包、千问、Kimi 电脑版用这个浏览器就行；AI 在另一个浏览器的网页里，才在确认前点「AI 在另一个浏览器的网页里？复制链接」。网页关了，双击桌面的 ForeverLink Pairing。" },
      { head = "第 4 步：在 AI 里添加 ForeverLink", tabs = {
        { id = "doubao", name = "豆包", copy = MCP,
          body = "打开豆包电脑版（手机和网页版没有这个菜单）：插件·技能·伙伴 → 添加 → 新建自定义连接器。名称填 ForeverLink，类型下拉选 HTTP，把下面的地址粘贴进去，点「保存」，再在列表里点「去授权」。" },
        { id = "qwen", name = "千问办公", copy = MCP,
          body = "打开千问办公电脑版：扩展 → 连接器 → 添加 → 手动填写配置。类型选 Streamable HTTP，名称填 foreverlink，URL 粘贴下面的地址，点「添加」。弹出网页立刻点「允许读取」，再到「已安装 → 自定义」打开开关。" },
        { id = "kimi", name = "Kimi 工作", copy = KIMI,
          body = "打开 Kimi 工作，新建任务，输入 /plugin，选「创建插件」。把下面整段话复制发过去，不用看懂也不用改。做好后到 插件 → 个人 → ForeverLink → 安装。之后跳到 127.0.0.1 开头的网页是正常的。" },
        { id = "chatgpt", name = "ChatGPT", copy = MCP,
          body = "下载 wowforeverlink.com/download/plugin。网页版（付费）：Plugins → Add → Upload plugin archive，再点 Install → Connect。\n无法上传？按上图添加 OAuth 自定义连接器。" },
      } },
      { id = "consent", head = "第 5 步：点「允许读取」",
        body = "授权时浏览器会打开 ForeverLink 网页。游戏是全屏的话按 Alt+Tab 切出去看。确认上面是你的角色，点「允许读取」，然后回到 AI。同一个魔兽账号下的小号也一起授权了：AI 看的是你最近登录的角色，想问哪个就先登录哪个。" },
      { id = "ask", head = "好了，直接问",
        body = "新开对话。豆包选「工作」，ChatGPT 输入 @ForeverLink，千问办公开启 foreverlink。试着问「你能看到我的哪个角色？什么时候更新的？哪几件装备没附魔？」" },
      { id = "trouble", head = "卡住了？",
        body = "在游戏聊天框输入 /flk guide 重看教程。\n有问题欢迎反馈：GitHub 或 X @hubeiqiao", copy = ISSUES },
    },
  },
  en = {
    lang = "en", title = "ForeverLink setup guide", prev = "Back", next = "Next", finish = "Done", copy = "Ctrl+C to copy",
    otherAssistant = "Any other assistant that supports remote MCP with OAuth: add the server URL and sign in.",
    addon = "Addon installed and recording", helper = "Helper installed",
    nudge = "Finish setup: install the helper (" .. SITE .. "), then connect your AI. Type /flk guide for the picture guide",
    pages = {
      { id = "intro", head = "Let your AI read your character",
        body = "Install the helper to connect your AI, then ask about your character. Read-only: no password, and it can’t change anything in the game. About 5 minutes." },
      { id = "download", head = "Step 1: download the helper on this PC",
        body = "Press Ctrl+C to copy the address below. If WoW is fullscreen, press Alt+Tab. Open it in your browser, click “Download ForeverLinkSetup.exe”, then come back and click Next.", copy = SITE },
      { id = "install", head = "Step 2: double-click it",
        body = "Use the file from wowforeverlink.com or GitHub. If Windows warns you, click “More info”, check it’s ForeverLinkSetup.exe, then “Run anyway”. When ForeverLink Pairing opens, fully quit and reopen WoW to continue at step 3." },
      { id = "approve", head = "Step 3: approve in your browser",
        body = "Check your character. Click “Approve and link this browser”, then “Confirm link”. For another browser, first use “AI in a different web browser? Copy link” and open it there. Click Next in WoW. Page closed? Double-click ForeverLink Pairing." },
      { head = "Step 4: add ForeverLink to your AI", tabs = {
        { id = "chatgpt", name = "ChatGPT", copy = MCP,
          body = "Get the ZIP at wowforeverlink.com/download/plugin. Web (paid): Plugins → Add → Upload plugin archive → Install → Connect.\nNo upload? Use the OAuth connector shown above." },
        { id = "claude", name = "Claude", copy = MCP,
          body = "Get the ZIP at wowforeverlink.com/download/plugin. Customize → Plugins → Add → Upload plugin, then Connect in ForeverLink.\nNo upload? The site’s Open Claude link opens the form above." },
        { id = "gemini", name = "Gemini", copy = MCP,
          body = "US only, 18+, personal Google account. gemini.google.com → Settings → Connected Apps → Custom apps → Add a custom app. Paste the URL below, sign in, and click Allow read access." },
        { id = "grok", name = "Grok", copy = MCP,
          body = "On a paid plan, open grok.com/connectors → New Connector → Custom. Paste the URL below, sign in, and click Allow read access." },
        { id = "perplexity", name = "Perplexity", copy = MCP,
          body = "On Perplexity Pro or higher, open Settings → Connectors → + Custom connector → Remote. Paste the URL below and sign in." },
        { id = "lechat", name = "Le Chat by Mistral", copy = MCP,
          body = "Open Connectors → + Add Connector → Custom MCP Connector. Paste the URL below, leave the client secret empty, and sign in." },
      } },
      { id = "consent", head = "Step 5: click “Allow read access”",
        body = "Your browser opens ForeverLink. In fullscreen WoW, press Alt+Tab. Check your character, click “Allow read access”, then return to your AI. Other characters on this WoW account are included. Your AI reads the one you played last." },
      { id = "ask", head = "Done. Just ask",
        body = "Start a chat with ForeverLink enabled. In ChatGPT, type @ForeverLink. Ask “Which character can you see, when was it last updated, and which of my gear has no enchant?”" },
      { id = "trouble", head = "Stuck?",
        body = "Type /flk guide in WoW chat to reopen this guide.\nQuestions or bugs? GitHub or X @hubeiqiao", copy = ISSUES },
    },
  },
}

-- On a Mac the helper is installed with one Terminal command instead of an .exe.
local MAC_CMD = "curl -fsSL https://wowforeverlink.com/mac | bash"
local MAC = {
  zh = {
    { id = "mac1", head = "第 1 步：打开「终端」",
      body = "在 Mac 上同时按 Command 和空格，输入「终端」，回车打开。终端是 Mac 自带的程序。" },
    { id = "mac2", head = "第 2 步：粘贴命令，回车",
      body = "按 Command+C 复制下方命令，粘贴到终端按回车，安装助手和插件。「ForeverLink 配对」页打开后，完全退出并重开魔兽世界，从第 3 步继续。", copy = MAC_CMD },
  },
  en = {
    { id = "mac1", head = "Step 1: open Terminal",
      body = "On your Mac press Command and Space together, type Terminal and press Return. Terminal comes with every Mac." },
    { id = "mac2", head = "Step 2: paste one line, press Return",
      body = "Press Command+C, paste the line below into Terminal, then press Return to install the helper and addon. When ForeverLink Pairing opens, fully quit and reopen WoW to continue at step 3.", copy = MAC_CMD },
  },
}
for lang, pages in pairs(MAC) do TEXT[lang].macPages = pages end
TEXT.zh.macCopy, TEXT.en.macCopy = "Command+C 复制", "Command+C to copy"

local resolved
local function text()
  if resolved then return resolved end
  local locale = GetLocale and GetLocale()
  local t = (locale == "zhCN" or locale == "zhTW") and TEXT.zh or TEXT.en
  if IsMacClient and IsMacClient() then
    local pages = {}
    for i, page in ipairs(t.pages) do pages[i] = page end
    pages[2], pages[3] = t.macPages[1], t.macPages[2]
    -- Mac keys: Ctrl+C and Alt+Tab do nothing there.
    local function mac(s) return s and (s:gsub("Ctrl%+C", "Command+C"):gsub("Alt%+Tab", "Command+Tab")) end
    for i, page in ipairs(pages) do
      local p = setmetatable({ body = mac(page.body) }, { __index = page })
      if page.tabs then
        p.tabs = {}
        for j, tab in ipairs(page.tabs) do p.tabs[j] = setmetatable({ body = mac(tab.body) }, { __index = tab }) end
      end
      pages[i] = p
    end
    t = setmetatable({ pages = pages, copy = t.macCopy }, { __index = t })
  end
  resolved = t
  return t
end

local function helperInstalled()
  return ForeverLinkHelper and ForeverLinkHelper.installed
end

local W, H, ART_W, ART_H = 560, 500, 512, 256
local CONNECT = 4

local panel
local function build()
  local t = text()
  local ok, f = pcall(CreateFrame, "Frame", "ForeverLinkGuide", UIParent, "BasicFrameTemplateWithInset")
  if not ok then f = CreateFrame("Frame", "ForeverLinkGuide", UIParent, BackdropTemplateMixin and "BackdropTemplate" or nil) end
  f:SetSize(W, H)
  f:SetPoint("CENTER", 0, 40)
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

  f.head = f:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
  f.head:SetPoint("TOPLEFT", 24, -38)

  f.status = f:CreateFontString(nil, "OVERLAY", "GameFontGreen")
  f.status:SetPoint("TOPRIGHT", -24, -42)

  local appTabs = t.pages[CONNECT + 1].tabs
  local extraTabHeight = #appTabs > 4 and 26 or 0
  f.tabs = {}
  for i = 1, #appTabs do
    local tab = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
    tab:SetSize(i == 6 and 148 or 96, 22)
    tab:SetPoint("TOPLEFT", 24 + ((i - 1) % 4) * 100, -64 - math.floor((i - 1) / 4) * 26)
    tab:SetScript("OnClick", function() f.tab = i; f:Render() end)
    f.tabs[i] = tab
  end

  f.art = f:CreateTexture(nil, "ARTWORK")
  f.art:SetSize(ART_W, ART_H)

  if t.otherAssistant then
    f.otherAssistant = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    f.otherAssistant:SetPoint("BOTTOMLEFT", 24, 80)
    f.otherAssistant:SetText(t.otherAssistant)
  end

  f.body = f:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  f.body:SetPoint("TOPLEFT", f.art, "BOTTOMLEFT", 0, -12)
  f.body:SetWidth(ART_W)
  f.body:SetJustifyH("LEFT")
  f.body:SetSpacing(3)

  local box = CreateFrame("EditBox", nil, f, "InputBoxTemplate")
  box:SetSize(380, 24)
  box:SetPoint("BOTTOMLEFT", 34, 52)
  box:SetAutoFocus(false)
  box:SetScript("OnTextChanged", function(self) if self.value and self:GetText() ~= self.value then self:SetText(self.value); self:HighlightText() end end)
  box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus(); f:Hide() end)
  f.box = box
  f.hint = f:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  f.hint:SetPoint("LEFT", box, "RIGHT", 10, 0)
  f.hint:SetText(t.copy)

  f.prev = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.prev:SetSize(100, 24)
  f.prev:SetPoint("BOTTOMLEFT", 24, 16)
  f.prev:SetText(t.prev)
  f.prev:SetScript("OnClick", function() f.page = math.max(1, f.page - 1); f:Render() end)

  f.next = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.next:SetSize(120, 24)
  f.next:SetPoint("BOTTOMRIGHT", -24, 16)
  f.next:SetScript("OnClick", function()
    if f.page < #t.pages then
      f.page = f.page + 1
      f:Render()
    else
      ForeverLinkDB = ForeverLinkDB or {}
      ForeverLinkDB.guideDone = true
      f:Hide()
    end
  end)

  f.dots = {}
  for i = 1, #t.pages do
    local dot = f:CreateTexture(nil, "OVERLAY")
    dot:SetSize(10, 10)
    dot:SetPoint("BOTTOM", f, "BOTTOM", (i - (#t.pages + 1) / 2) * 16, 22)
    f.dots[i] = dot
  end

  function f:Render()
    local page = t.pages[self.page]
    local item = page
    local tabHeight = page.tabs and extraTabHeight or 0
    f:SetHeight(H + (tabHeight > 0 and tabHeight + 18 or 0))
    self.art:SetPoint("TOP", 0, -92 - tabHeight)
    if t.otherAssistant then self.otherAssistant:SetShown(page.tabs ~= nil) end
    for i, tab in ipairs(self.tabs) do
      local app = page.tabs and page.tabs[i]
      tab:SetShown(app ~= nil)
      if app then
        tab:SetText(app.name)
        if i == self.tab then tab:LockHighlight() else tab:UnlockHighlight() end
      end
    end
    if page.tabs then item = page.tabs[self.tab] or page.tabs[1] end
    self.head:SetText(page.head)
    self.status:SetText(self.page == 1 and (CHECK .. t.addon) or (self.page == CONNECT and helperInstalled() and (CHECK .. t.helper)) or "")
    self.art:SetTexture(MEDIA .. item.id .. "-" .. t.lang)
    self.art:SetTexCoord(0, 1, 0, 1)
    self.body:SetText(item.body)
    self.box.value = item.copy
    self.box:SetShown(item.copy ~= nil)
    self.hint:SetShown(item.copy ~= nil)
    if item.copy then self.box:SetText(item.copy); self.box:SetCursorPosition(0) end
    self.prev:SetShown(self.page > 1)
    self.next:SetText(self.page < #t.pages and t.next or t.finish)
    for i, dot in ipairs(self.dots) do
      dot:SetTexture(i == self.page and "Interface\\COMMON\\Indicator-Yellow" or "Interface\\COMMON\\Indicator-Gray")
    end
  end

  -- Escape and the close button hide it for this session; finishing the last page counts as done.
  table.insert(UISpecialFrames, "ForeverLinkGuide")
  return f
end

local function show(page)
  panel = panel or build()
  panel.page = page or 1
  panel.tab = panel.tab or 1
  panel:Render()
  panel:Show()
end
ForeverLinkGuideShow = function() show(helperInstalled() and CONNECT or 1) end

-- guideDone, not the 0.4.9 guideSeen flag: players who dismissed the old one-line panel see this guide once.
local function done()
  return ForeverLinkDB and ForeverLinkDB.guideDone
end

local watcher = CreateFrame("Frame")
watcher:RegisterEvent("PLAYER_ENTERING_WORLD")
watcher:SetScript("OnEvent", function(_, _, isLogin)
  -- A /reload stays quiet, except right after the helper was installed: then the guide continues at step 3.
  if isLogin == false and (done() or not helperInstalled()) then return end
  watcher:UnregisterEvent("PLAYER_ENTERING_WORLD")
  if done() then
    if not helperInstalled() then print("|cff88ccffForeverLink|r " .. text().nudge) end
  else
    C_Timer.After(4, ForeverLinkGuideShow)
  end
end)
