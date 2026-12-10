-- In-game setup guide: one page per step, each with a picture, so a player who
-- has never used an AI assistant can follow it. Shown at login until finished.
-- Helper.lua is rewritten by the ForeverLink helper; the copy shipped here leaves
-- it unset. With the helper installed, the guide starts at "connect your AI".

local SITE = "wowforeverlink.com/go"
local MCP = "https://mcp.wowforeverlink.com/mcp"
local MEDIA = "Interface\\AddOns\\ForeverLink\\Media\\"
local CHECK = "|TInterface\\RaidFrame\\ReadyCheck-Ready:14|t "
local KIMI = "把远程 MCP 服务器 " .. MCP .. " 做成个人插件。id 用 foreverlink，显示名称用 ForeverLink。服务器使用标准 MCP OAuth 登录，不要设置 token 或 header。验证通过后，把它注册到我的个人插件市场。"

local TEXT = {
  zh = {
    lang = "zh", title = "ForeverLink 新手教程", prev = "上一步", next = "下一步", finish = "完成", copy = "Ctrl+C 复制",
    addon = "插件已装好，正在记录", helper = "助手已装好",
    nudge = "还差两步：电脑上装助手（" .. SITE .. "），再在 AI 里连接。输入 /flk guide 看图文教程",
    pages = {
      { id = "intro", head = "让 AI 读懂你的角色",
        body = "游戏插件已经装好。再在电脑上装一个小助手，把角色交给豆包、ChatGPT 这些 AI，就能直接问「按我的专业和图纸，做什么最赚金币」。只读，不碰账号密码，改不了游戏里任何东西。大约 5 分钟。" },
      { id = "download", head = "第 1 步：在电脑上下载助手",
        body = "游戏插件自己不能联网，要靠这个免费开源的小助手。按 Ctrl+C 复制下面的地址，游戏全屏的话按 Alt+Tab 切出去，粘贴到浏览器顶部的地址栏打开，点「下载 ForeverLinkSetup.exe」。下载好先点「下一步」看怎么装。", copy = SITE },
      { id = "install", head = "第 2 步：双击安装",
        body = "只用官网或 GitHub 官方页面的文件。双击后会弹出蓝色提示，因为这个免费工具没买微软签名：点「更多信息」，确认是 ForeverLinkSetup.exe，再点「仍要运行」。装好后浏览器会打开「ForeverLink 配对」页，先回到游戏输入 /reload，教程接着第 3 步。" },
      { id = "approve", head = "第 3 步：在浏览器里批准",
        body = "切到浏览器的「ForeverLink 配对」页，确认上面是你的角色，点「批准并关联此浏览器」，再在新打开的页面点「确认关联」，然后回来点「下一步」。豆包、千问、Kimi 电脑版就用这个浏览器；只有 AI 在另一个浏览器的网页里，才点「复制链接」到那边打开。页面关了，双击桌面上的 ForeverLink Pairing。" },
      { head = "第 4 步：在 AI 里添加 ForeverLink", tabs = {
        { id = "doubao", name = "豆包", copy = MCP,
          body = "打开豆包电脑版（手机和网页版没有这个菜单）：插件·技能·伙伴 → 添加 → 新建自定义连接器。名称填 ForeverLink，类型下拉选 HTTP，把下面的地址粘贴进去，点「保存」，再在列表里点「去授权」。" },
        { id = "qwen", name = "千问办公", copy = MCP,
          body = "打开千问办公电脑版：扩展 → 连接器 → 添加 → 手动填写配置。类型选 Streamable HTTP，名称填 foreverlink，URL 粘贴下面的地址，点「添加」。弹出网页立刻点「允许读取」，再到「已安装 → 自定义」打开开关。" },
        { id = "kimi", name = "Kimi", copy = KIMI,
          body = "打开 Kimi 工作，新建任务，输入 /plugin，选「创建插件」。把下面整段话复制发过去，不用看懂也不用改。做好后到 插件 → 个人 → ForeverLink → 安装。之后跳到 127.0.0.1 开头的网页是正常的。" },
        { id = "chatgpt", name = "ChatGPT", copy = MCP,
          body = "要用 ChatGPT 网页版付费账号，没有的话用豆包。Plugins → Add → Add custom MCP server，名称填 ForeverLink，粘贴下面的地址，Authentication 选 OAuth，点 Create，再依次点 Install 和 Connect。" },
      } },
      { id = "consent", head = "第 5 步：点「允许读取」",
        body = "授权时浏览器会打开 ForeverLink 网页。游戏是全屏的话按 Alt+Tab 切出去看。确认上面是你的角色，点「允许读取」，然后回到 AI。同一个魔兽账号下的小号也一起授权了：AI 看的是你最近登录的角色，想问哪个就先登录哪个。" },
      { id = "ask", head = "好了，直接问",
        body = "在 AI 里新开一个对话，像问朋友一样问。豆包先选「工作」模式，ChatGPT 先输入 @ForeverLink，千问确认 foreverlink 开关开着。回答上方出现「ForeverLink · 只读」就是连上了。" },
      { id = "trouble", head = "卡住了？",
        body = "以后随时在游戏聊天框输入 /flk guide 重看这个教程。" },
    },
  },
  en = {
    lang = "en", title = "ForeverLink setup guide", prev = "Back", next = "Next", finish = "Done", copy = "Ctrl+C to copy",
    addon = "Addon installed and recording", helper = "Helper installed",
    nudge = "Two steps left: install the helper (" .. SITE .. "), then connect your AI. Type /flk guide for the picture guide",
    pages = {
      { id = "intro", head = "Let your AI read your character",
        body = "The addon is installed. Add a small helper on your PC to hand your character to ChatGPT or Claude, then ask “What should I craft for gold at today’s prices?”. Read-only: no password, and it can’t change anything in the game. About 5 minutes." },
      { id = "download", head = "Step 1: download the helper on this PC",
        body = "Press Ctrl+C to copy the address below. If WoW is fullscreen, press Alt+Tab. Paste it into your browser’s address bar, click “Download ForeverLinkSetup.exe”, then come back and click Next.", copy = SITE },
      { id = "install", head = "Step 2: double-click it",
        body = "Only use the file from wowforeverlink.com or the official GitHub page. Windows warns because this free tool isn’t paid-signed: click “More info”, check it’s ForeverLinkSetup.exe, then “Run anyway”. Your browser then opens the ForeverLink Pairing page. Go back to WoW and type /reload; this guide continues at step 3." },
      { id = "approve", head = "Step 3: approve in your browser",
        body = "Switch to the ForeverLink Pairing page in your browser. Check it’s your character, click “Approve and link this browser”, then “Confirm link”, and come back for Next. AI in a different web browser? Copy the link there instead. Page closed? Double-click ForeverLink Pairing on your desktop." },
      { head = "Step 4: add ForeverLink to your AI", tabs = {
        { id = "chatgpt", name = "ChatGPT", copy = MCP,
          body = "ChatGPT on the web (paid plan): Plugins → Add → Add custom MCP server. Name it ForeverLink, paste the address below, choose OAuth, Create, then Install and Connect." },
        { id = "claude", name = "Claude", copy = MCP,
          body = "Claude: Customize → Connectors → Add custom connector. Name it ForeverLink, paste the address below, Add, then Connect. Other AI apps: paste this address where they add a custom connector." },
      } },
      { id = "consent", head = "Step 5: click “Allow read access”",
        body = "When you connect, your browser opens a ForeverLink page. If WoW is fullscreen, press Alt+Tab. Check that it shows your character, click “Allow read access”, then go back to your AI. Other characters on the same WoW account are covered too: your AI reads the one you played last." },
      { id = "ask", head = "Done. Just ask",
        body = "Start a new chat and ask like you’d ask a friend. In ChatGPT, type @ForeverLink first; in Claude, make sure ForeverLink is on. “ForeverLink · read-only” above the answer means it worked." },
      { id = "trouble", head = "Stuck?",
        body = "Type /flk guide in WoW chat any time to see this guide again." },
    },
  },
}

-- On a Mac the helper is installed with one Terminal command instead of an .exe.
local MAC_CMD = "curl -fsSL https://wowforeverlink.com/mac | bash"
local MAC = {
  zh = {
    { id = "mac1", head = "第 1 步：打开「终端」",
      body = "在 Mac 上同时按 ⌘ Command 和空格，输入「终端」，回车打开。终端是 Mac 自带的程序。" },
    { id = "mac2", head = "第 2 步：粘贴命令，回车",
      body = "按 ⌘ Command+C 复制下面这行，粘贴到终端里，按回车。它会下载免费开源的小助手，先校验文件没被改过再安装，插件也一起装好。浏览器会打开「ForeverLink 配对」页，先回到游戏输入 /reload，教程会接着第 3 步。", copy = MAC_CMD },
  },
  en = {
    { id = "mac1", head = "Step 1: open Terminal",
      body = "On your Mac press ⌘ Command and Space together, type Terminal and press Return. Terminal comes with every Mac." },
    { id = "mac2", head = "Step 2: paste one line, press Return",
      body = "Press ⌘ Command+C to copy the line below, paste it into Terminal and press Return. It downloads the free, open-source helper, checks the file wasn’t changed, and installs it with the addon. Your browser opens the ForeverLink Pairing page. Then type /reload in WoW and this guide continues at step 3.", copy = MAC_CMD },
  },
}
for lang, pages in pairs(MAC) do TEXT[lang].macPages = pages end
TEXT.zh.macCopy, TEXT.en.macCopy = "⌘C 复制", "⌘C to copy"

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
    local function mac(s) return s and (s:gsub("Ctrl%+C", "⌘C"):gsub("Alt%+Tab", "⌘+Tab")) end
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

  -- App tabs (step 3 only).
  f.tabs = {}
  for i = 1, 4 do
    local tab = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
    tab:SetSize(96, 22)
    tab:SetPoint("TOPLEFT", 24 + (i - 1) * 100, -64)
    tab:SetScript("OnClick", function() f.tab = i; f:Render() end)
    f.tabs[i] = tab
  end

  f.art = f:CreateTexture(nil, "ARTWORK")
  f.art:SetSize(ART_W, ART_H)
  f.art:SetPoint("TOP", 0, -92)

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
