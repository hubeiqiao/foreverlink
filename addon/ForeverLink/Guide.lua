-- In-game setup guide: one page per step, each with a picture, so a player who
-- has never used an AI assistant can follow it. Shown at login until finished.
-- Helper.lua is rewritten by the ForeverLink helper; the copy shipped here leaves
-- it unset until the first upload. Before that only the player knows whether the client is
-- installed, so the first page asks. With it installed, the guide starts at "connect your AI".

local _, addon = ...
local china = type(addon) == "table" and addon.china

local SITE = "wowforeverlink.com/go"
local MCP = "https://mcp.wowforeverlink.com/mcp"
local CHATGPT = "https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa"
local ISSUES = "https://github.com/hubeiqiao/foreverlink/issues"
local MEDIA = "Interface\\AddOns\\ForeverLink\\Media\\"
local CHECK = "|TInterface\\RaidFrame\\ReadyCheck-Ready:14|t "
local KIMI = "把远程 MCP 服务器 " .. MCP .. " 做成个人插件。id 用 foreverlink，显示名称用 ForeverLink。服务器使用标准 MCP OAuth 登录，不要设置 token 或 header。验证通过后，把它注册到我的个人插件市场。"
local FEEDBACK = {
  zh = "有问题欢迎反馈：GitHub 或 X @hubeiqiao",
  en = "Questions or bugs? GitHub or X @hubeiqiao",
}
local COMBAT = {
  zh = "ForeverLink：战斗中无法打开设置，脱战后再试。",
  en = "ForeverLink: settings can't open in combat. Try again after combat.",
}
local GEAR_QUESTION = {
  zh = "你能看到我的装备吧，哪几件没附魔？",
  en = "You can see my gear, right? Which pieces have no enchant?",
}
local TALENT_QUESTION = {
  zh = "我这个天赋可以的吧？",
  en = "Is my talent build OK?",
}
local VOICE = {
  zh = { id = "voice", button = "打开图文教程", head = "边玩边语音问 ChatGPT",
    body = "在 ChatGPT 网页版或桌面版新开对话，输入 @ 选择 ForeverLink，再点语音按钮。回到游戏，问「" .. TALENT_QUESTION.zh .. "」" },
  en = { id = "voice", button = "Open the setup guide", head = "Talk to ChatGPT while you play",
    body = "In ChatGPT on the web or desktop, start a chat, type @ and pick ForeverLink, then click the voice button. Back in WoW, ask “" .. TALENT_QUESTION.en .. "”" },
}

local WHY = {
  zh = "插件不能联网，所以要靠 ForeverLink 客户端把数据交给 AI。它是开源的，你也可以全部自己部署，见 wowforeverlink.com 的「自部署」。",
  en = "Addons can’t go online, so the ForeverLink client passes your data to the AI. It’s open source, and you can host everything yourself: see “Self-host” on wowforeverlink.com.",
}

-- The questions of the last page. Hints.lua offers the same wording at the moment it helps.
local QUESTIONS = {
  zh = {
    sell = "看看我的专业、库存和两个拍卖行，今天卖什么、卖多少、挂多少钱？",
    flip = "现在有什么值得倒卖？看走势、存量和蓝贴，告诉我买多少、跌到多少钱该停手。",
    fight = "复盘我上一场 BOSS 战：和我之前几次、和本职业的最佳打法比，手法和键位该怎么改？",
    improve = "我先补什么？各来源的 BIS 装备、附魔、食物药剂一起比，每项花多少金？",
    -- Offered by a hint only.
    reward = "我正要交任务，几个奖励选哪个？和我身上的装备比，都用不上就选卖得贵的。",
    quests = "看看我的任务日志：先做哪几个，按什么路线走最顺？哪些可以顺路一起做？",
    stuck = "我刚在野外连死两次：被什么打死的？按我现在的等级、装备和技能该怎么打，还是先换个地方？",
    bags = "我的背包满了：哪些可以扔，哪些卖商人，哪些该留着或上拍卖行？",
    level = "我升级了：天赋点加哪里，有什么新技能要学，接下来去哪练？主城有什么 buff、拍卖行有什么便宜药剂和食物能加快练级？",
    craft = "帮我规划练专业：从现在的点数练到 300，做什么最省钱？材料我有多少，还要买什么？",
    week = "新的一周开始了：团本进度、周常任务和专业冷却，我先做哪几件？",
  },
  en = {
    sell = "Look at my professions, my stock and both auction houses. What should I sell today, how many, and at what price?",
    flip = "What is worth flipping now? Check the trend, supply and official changes, then tell me how many to buy and when to stop.",
    fight = "Review my last boss fight. Compared with my earlier pulls and best practice for my class and role, what should I change in my play and keybinds?",
    improve = "What should I improve next? Compare BiS gear from every source, enchants, food and potions, with the gold cost of each.",
    reward = "I am about to turn in a quest. Which reward should I pick? Compare them with my gear, and if none helps, take the one that sells best.",
    quests = "Look at my quest log. Which quests should I do first, in what route, and which can I do together?",
    stuck = "I just died twice out in the world. What killed me? How should I fight it at my level, gear and skills, or should I go elsewhere?",
    bags = "My bags are full. What can I throw away, what should I sell to a vendor, and what should I keep or auction?",
    level = "I leveled up. Which talent and new skills, and where to level next? Which city buffs, cheap elixirs and food help?",
    craft = "Plan my profession from its current skill to 300. What is cheapest to make, which materials do I have, and what must I buy?",
    week = "A new week has started. Raid lockouts, weekly quests and profession cooldowns: what should I do first?",
    wipe = not china and "I lead the raid. Review that wipe: how did the first player die, and which three things do we change next pull?" or nil,
  },
}
local function scenario(id, name, questions)
  return { name = name, art = "ask-" .. id, body = table.concat(questions, "\n"), copy = questions[1] }
end

local TEXT = {
  zh = {
    lang = "zh", copyForAI = "复制给 AI", title = "ForeverLink 新手教程", prev = "上一步", next = "下一步", finish = "完成", copy = "Ctrl+C 复制",
    hasClient = "客户端已装好", save = "客户端已装好，保存角色", notYet = "还没装客户端",
    saveNote = "保存时会重新载入界面，几秒就好。",
    saveCombat = "ForeverLink：战斗中不能保存，脱战后再点。",
    addon = "插件已装好，正在记录", helper = "ForeverLink 客户端已装好",
    nudge = "继续设置：安装 ForeverLink 客户端（" .. SITE .. "），再在 AI 里连接。输入 /flk guide 看图文教程",
    pages = {
      { id = "intro", head = "让 AI 读懂你的角色", extraBodyHeight = 52,
        body = "让 AI 按你的专业、库存和行情分析该卖什么，也能复盘战斗、提升角色。\n游戏插件已经装好。再在电脑上安装 ForeverLink 客户端，把角色交给 ChatGPT、豆包这些 AI，就能问自己的角色数据。只读，不碰账号密码，改不了游戏里任何东西。大约 5 分钟。" },
      { id = "download", head = "第 1 步：下载 ForeverLink 客户端", extraBodyHeight = 44,
        body = WHY.zh .. "\n点一下下面的输入框，按 Ctrl+C 复制地址，全屏时按 Alt+Tab 切出去，在浏览器打开，点「下载 ForeverLinkSetup.exe」，再回来点「下一步」。", copy = SITE },
      { id = "install", head = "第 2 步：双击安装",
        body = "只用官网或 GitHub 的文件。双击后若出现 Windows 提示，点「更多信息」，确认是 ForeverLinkSetup.exe，再点「仍要运行」。安装完成、浏览器打开 ForeverLink 网页后，完全退出并重开魔兽世界，从第 3 步继续。" },
      { head = "第 3 步：在 AI 里添加", tabs = {
        { id = "chatgpt", name = "ChatGPT", copy = CHATGPT,
          body = "先在浏览器登录 ChatGPT，再打开下面的地址，点 Connect（连接）。" },
        { id = "doubao", name = "豆包", copy = MCP,
          body = "打开豆包电脑版（手机和网页版没有这个菜单）：插件·技能·伙伴 → 添加 → 新建自定义连接器。填写连接器名称，类型下拉选 HTTP，把下面的地址粘贴进去，点「保存」，再在列表里点「去授权」。" },
        { id = "qwen", name = "千问办公", copy = MCP,
          body = "打开千问办公电脑版：扩展 → 连接器 → 添加 → 手动填写配置。类型选 Streamable HTTP，填写连接器名称，URL 粘贴下面的地址，点「添加」。按下一步完成授权，再到「已安装 → 自定义」打开开关。" },
        { id = "kimi", name = "Kimi 工作", copy = KIMI,
          body = "打开 Kimi 工作，新建任务，输入 /plugin，选「创建插件」。把下面整段话复制发过去，不用看懂也不用改。做好后到 插件 → 个人 → ForeverLink → 安装。打开授权页后按下一步操作。" },
      } },
      { id = "consent", head = "第 4 步：批准连接",
        body = "在 AI 里点连接后，按 Alt+Tab 切到浏览器。在授权页点「在这台电脑上批准」，核对角色和魔兽账号后，在本机页面点「允许并连接」，会自动回到 AI。" },
      { id = "approve", head = "批准没成功？用配对码",
        body = "在玩魔兽的电脑上双击桌面上的 ForeverLink Pairing，点「获取配对码」。回到 AI 打开的 ForeverLink 授权页粘贴，点「继续」，再点「允许读取」。" },
      { id = "ask", head = "好了，直接问",
        body = "新开对话。ChatGPT 输入 @ 选择 ForeverLink，豆包选「工作」，千问办公开启连接器。试着问「" .. GEAR_QUESTION.zh .. "」" },
      { id = "questions", head = "试试这些问题", tabWidth = 98, tabsPerRow = 5, extraBodyHeight = 36, tabs = {
        scenario("sell", "卖东西", {
          QUESTIONS.zh.sell,
          "我的配方里做哪些最赚钱？做出来卖商人能不能打平？",
          "拍卖行已经卖出去、还没到邮箱的有哪些？",
        }),
        scenario("flip", "倒卖", {
          QUESTIONS.zh.flip,
          "按我现在攒钱的速度，多久买得起坐骑？",
        }),
        scenario("fight", "复盘自己", { QUESTIONS.zh.fight, TALENT_QUESTION.zh }),
        scenario("improve", "提升角色", {
          QUESTIONS.zh.improve,
          "开团前看看我哪几件还没附魔，上什么最划算？材料去哪个拍卖行买最便宜？",
          "我手上的任务做到哪里了，下一步去哪里？",
        }),
      } },
      VOICE.zh,
      { id = "trouble", head = "卡住了？",
        body = "在游戏聊天框输入 /flk guide 重看教程。\n" .. FEEDBACK.zh, copy = ISSUES },
    },
  },
  en = {
    lang = "en", copyForAI = "Copy for AI", title = "ForeverLink setup guide", prev = "Back", next = "Next", finish = "Done", copy = "Ctrl+C to copy",
    otherAssistant = "Other assistants with remote MCP and OAuth: add the server URL and connect.",
    hasClient = "Client installed", save = "Client installed: save character", notYet = "Not installed",
    saveNote = "Saving reloads the interface. It takes a few seconds.",
    saveCombat = "ForeverLink: can't save in combat. Try again after combat.",
    addon = "Addon installed and recording", helper = "ForeverLink client installed",
    nudge = "Finish setup: install the ForeverLink client (" .. SITE .. "), then connect your AI. Type /flk guide for the picture guide",
    pages = {
      { id = "intro", head = "Let your AI read your character", extraBodyHeight = 68,
        body = "Find out what to sell from your professions, stock and prices, review your fights and improve your character.\nInstall the ForeverLink client to connect your AI, then ask about your character. Read-only: no password, and it can’t change anything in the game. About 5 minutes." },
      { id = "download", head = "Step 1: download the ForeverLink client", extraBodyHeight = 80,
        body = WHY.en .. "\nClick the box below and press Ctrl+C to copy the address. If WoW is fullscreen, press Alt+Tab. Open it in your browser, click “Download ForeverLinkSetup.exe”, then come back and click Next.", copy = SITE },
      { id = "install", head = "Step 2: double-click it",
        body = "Use the file from wowforeverlink.com or GitHub. If Windows warns you, click “More info”, check it’s ForeverLinkSetup.exe, then “Run anyway”. When setup finishes and your browser opens ForeverLink, fully quit and reopen WoW, then continue at step 3." },
      { head = "Step 3: add ForeverLink", tabs = {
        { id = "chatgpt", name = "ChatGPT", copy = CHATGPT,
          body = "Sign in to ChatGPT in your browser, open the address below, then click Connect." },
        { id = "claude", name = "Claude", copy = MCP,
          body = "ZIP: wowforeverlink.com/download/plugin. Customize → Plugins → Add → Upload plugin → Connect. No upload? Customize → Connectors → Add custom connector. Paste the URL below, then Connect." },
        { id = "gemini", name = "Gemini", copy = MCP,
          body = "US only, 18+, personal Google account. gemini.google.com → Settings → Connected Apps → Custom apps → Add a custom app. Paste the URL below and sign in." },
        { id = "grok", name = "Grok", copy = MCP,
          body = "Open grok.com/connectors → New Connector → Custom. Paste the URL below and sign in." },
        { id = "perplexity", name = "Perplexity", copy = MCP,
          body = "Open Settings → Connectors → + Custom connector → Remote. Paste the URL below and sign in." },
        { id = "lechat", name = "Le Chat by Mistral", width = 148, copy = MCP,
          body = "Open Connectors → + Add Connector → Custom MCP Connector. Paste the URL below, leave the client secret empty, and sign in." },
      } },
      { id = "consent", head = "Step 4: approve the connection",
        body = "After Connect in your AI, press Alt+Tab to see your browser. Click “Approve on this computer”. Check your character and WoW account, then click “Allow and connect” on the local page. You return to your AI automatically." },
      { id = "approve", head = "Approval didn’t work? Use a pairing code",
        body = "On your WoW computer, double-click ForeverLink Pairing on the desktop and click Get pairing code. Go back to the ForeverLink page your AI opened, paste the code, click “Continue”, then “Allow read access”." },
      { id = "ask", head = "Done. Just ask",
        body = "Start a new chat. In ChatGPT, type @ and pick ForeverLink. Ask “" .. GEAR_QUESTION.en .. "”" },
      { id = "questions", head = "Try these questions", tabWidth = 98, tabsPerRow = 5, extraBodyHeight = 104, tabs = {
        scenario("sell", "Sell", {
          QUESTIONS.en.sell,
          "Which of my recipes make the most money? Can I at least break even selling them to a vendor?",
          "What has sold on the auction house but not reached my mailbox yet?",
        }),
        scenario("flip", "Flip", {
          QUESTIONS.en.flip,
          "At my current pace, how long until I can afford my mount?",
        }),
        scenario("fight", "My fight", { QUESTIONS.en.fight, TALENT_QUESTION.en }),
        scenario("improve", "Improve", {
          QUESTIONS.en.improve,
          "Which of my gear still has no enchant? Which enchants are best value, and which auction house sells the materials cheapest?",
          "How far am I in my current quests, and where do I go next?",
        }),
        QUESTIONS.en.wipe and scenario("wipe", "Wipe review", { QUESTIONS.en.wipe }) or nil,
      } },
      VOICE.en,
      { id = "trouble", head = "Stuck?",
        body = "Type /flk guide in WoW chat to reopen this guide.\n" .. FEEDBACK.en, copy = ISSUES },
    },
  },
}

-- On a Mac the helper is installed with one Terminal command instead of an .exe.
local MAC_CMD = "curl -fsSL https://wowforeverlink.com/mac | bash"
local MAC = {
  zh = {
    { id = "mac1", head = "第 1 步：打开「终端」", extraBodyHeight = 36,
      body = WHY.zh .. "\n在 Mac 上同时按 Command 和空格，输入「终端」，回车打开。终端是 Mac 自带的程序。" },
    { id = "mac2", head = "第 2 步：粘贴命令，回车",
      body = "点下面的输入框，按 Command+C 复制命令，粘贴到终端并回车，安装 ForeverLink 客户端和插件。安装完成、浏览器打开 ForeverLink 网页后，完全退出并重开魔兽世界，从第 3 步继续。", copy = MAC_CMD },
  },
  en = {
    { id = "mac1", head = "Step 1: open Terminal", extraBodyHeight = 56,
      body = WHY.en .. "\nOn your Mac press Command and Space together, type Terminal and press Return. Terminal comes with every Mac." },
    { id = "mac2", head = "Step 2: paste one line, press Return",
      body = "Click the box and press Command+C. Paste into Terminal and press Return. When ForeverLink opens in your browser, fully quit and reopen WoW. Continue at step 3.", copy = MAC_CMD },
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

-- The player said the client is installed ("resume" until the guide reopens after the save).
local function hasClient()
  return helperInstalled() or (ForeverLinkDB and ForeverLinkDB.guideClient)
end

function ForeverLinkGuideText()
  local t = text()
  return {
    addon = CHECK .. t.addon, helper = helperInstalled() and (CHECK .. t.helper) or t.nudge,
    voice = VOICE[t.lang], feedback = FEEDBACK[t.lang], combat = COMBAT[t.lang], mcp = MCP, copy = t.copy, lang = t.lang,
    questions = QUESTIONS[t.lang], installed = helperInstalled() and true or false,
  }
end

local W, H, ART_W, ART_H = 560, 500, 512, 256
local CONNECT = 4
local TABS_PER_ROW, TAB_GAP, TAB_ROW_HEIGHT = 4, 4, 26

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

  local maxTabs = 0
  for _, page in ipairs(t.pages) do
    if page.tabs then maxTabs = math.max(maxTabs, #page.tabs) end
  end
  f.tabs, f.selectedTabs = {}, {}
  for i = 1, maxTabs do
    local tab = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
    tab:SetScript("OnClick", function() f.selectedTabs[f.page] = i; f:Render() end)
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

  -- Page 1 only, in the place of the copy box: try it before installing anything.
  f.copyForAI = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.copyForAI:SetSize(140, 24)
  f.copyForAI:SetPoint("BOTTOMLEFT", 24, 52)
  f.copyForAI:SetText(t.copyForAI)
  f.copyForAI:SetScript("OnClick", function() ForeverLinkCopyShow() end)

  -- Page 1 only. The first save needs a reload, which the game allows only on a click.
  f.client = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.client:SetSize(230, 24)
  f.client:SetPoint("BOTTOMRIGHT", -24, 52)
  f.client:SetScript("OnClick", function()
    if ForeverLinkUnsaved and InCombatLockdown and InCombatLockdown() then
      print(t.saveCombat)
      return
    end
    ForeverLinkDB = ForeverLinkDB or {}
    ForeverLinkDB.guideClient = ForeverLinkUnsaved and "resume" or true
    if ForeverLinkUnsaved then
      ReloadUI()
    else
      f.page = CONNECT
      f:Render()
    end
  end)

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
    local tabs = page.tabs
    local selected = self.selectedTabs[self.page] or 1
    local item = tabs and tabs[selected] or page
    local tabCount = tabs and #tabs or 0
    local tabWidth = page.tabWidth or 96
    local perRow = page.tabsPerRow or TABS_PER_ROW
    local tabHeight = math.max(0, math.ceil(tabCount / perRow) - 1) * TAB_ROW_HEIGHT
    local unsaved = self.page == 1 and ForeverLinkUnsaved
    local lineHeight = (unsaved or page.id == "voice") and 24 or 0 -- one more wrapped line
    self:SetHeight(H + (page.extraBodyHeight or 0) + lineHeight + (tabHeight > 0 and tabHeight + 18 or 0))
    self.art:SetPoint("TOP", 0, -92 - tabHeight)
    if t.otherAssistant then self.otherAssistant:SetShown(self.page == CONNECT) end
    local tabX = 24
    for i, tab in ipairs(self.tabs) do
      local entry = tabs and tabs[i]
      tab:SetShown(entry ~= nil)
      if entry then
        local row = math.floor((i - 1) / perRow)
        local column = (i - 1) % perRow
        local width = entry.width or tabWidth
        if column == 0 then tabX = 24 end
        tab:SetSize(width, 22)
        tab:SetPoint("TOPLEFT", tabX, -64 - row * TAB_ROW_HEIGHT)
        tabX = tabX + width + TAB_GAP
        tab:SetText(entry.name)
        if i == selected then tab:LockHighlight() else tab:UnlockHighlight() end
      end
    end
    self.head:SetText(page.head)
    self.status:SetText(self.page == 1 and (CHECK .. t.addon) or (self.page == CONNECT and helperInstalled() and (CHECK .. t.helper)) or "")
    local art = item.art or page.art or item.id
    self.art:SetTexture(MEDIA .. art .. "-" .. t.lang)
    self.art:SetTexCoord(0, 1, 0, 1)
    self.body:SetText(unsaved and item.body .. "\n" .. t.saveNote or item.body)
    self.box.value = item.copy
    self.box:SetShown(item.copy ~= nil)
    self.hint:SetShown(item.copy ~= nil)
    if item.copy then self.box:SetText(item.copy); self.box:SetCursorPosition(0) end
    self.copyForAI:SetShown(self.page == 1 and ForeverLinkCopyShow ~= nil)
    self.client:SetShown(self.page == 1 and (ForeverLinkUnsaved or not helperInstalled()) and true or false)
    self.client:SetText(ForeverLinkUnsaved and t.save or t.hasClient)
    self.prev:SetShown(self.page > 1)
    self.next:SetText(self.page == #t.pages and t.finish or (self.page == 1 and not hasClient() and t.notYet) or t.next)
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
  panel:Render()
  panel:Show()
end
-- With a page id (/flk ask passes "questions") it opens that page.
ForeverLinkGuideShow = function(id)
  local start = hasClient() and not ForeverLinkUnsaved and CONNECT or 1
  for i, page in ipairs(text().pages) do
    if id and page.id == id then start = i end
  end
  show(start)
end

-- guideDone, not the 0.4.9 guideSeen flag: players who dismissed the old one-line panel see this guide once.
local function done()
  return ForeverLinkDB and ForeverLinkDB.guideDone
end

local watcher = CreateFrame("Frame")
watcher:RegisterEvent("PLAYER_ENTERING_WORLD")
watcher:SetScript("OnEvent", function(_, _, isLogin)
  -- A /reload stays quiet, except after the first save or right after the helper was installed: then the
  -- guide continues at step 3.
  local resume = ForeverLinkDB and ForeverLinkDB.guideClient == "resume"
  if resume then ForeverLinkDB.guideClient = true end
  if isLogin == false and (done() or not (resume or helperInstalled())) then return end
  watcher:UnregisterEvent("PLAYER_ENTERING_WORLD")
  if done() then
    if not helperInstalled() and not ForeverLinkDB.nudged then
      ForeverLinkDB.nudged = true
      print("|cff88ccffForeverLink|r " .. text().nudge)
    end
  else
    C_Timer.After(4, function() ForeverLinkGuideShow() end)
  end
end)
