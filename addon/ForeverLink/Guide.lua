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
      { id = "download", head = "下载 ForeverLink 客户端", extraBodyHeight = 44,
        body = WHY.zh .. "\n点一下下面的输入框，按 Ctrl+C 复制地址，全屏时按 Alt+Tab 切出去，在浏览器打开，点「下载 ForeverLinkSetup.exe」，再回来点「下一步」。", copy = SITE },
      { id = "install", head = "安装客户端和插件",
        body = "双击官网或 GitHub 下载的文件。若 Windows 提示，点「更多信息」，确认是 ForeverLinkSetup.exe，再点「仍要运行」。点「同意并安装」或「安装」，再点「打开 ForeverLink」。完全退出并重开魔兽世界：无限，登录角色。" },
      { head = "在 AI 里添加 ForeverLink", tabs = {
        { id = "chatgpt", name = "ChatGPT", copy = CHATGPT,
          body = "先在浏览器登录 ChatGPT，再打开下面的地址，点 Connect（连接）。" },
        { id = "doubao", name = "豆包", copy = MCP,
          body = "打开豆包电脑版（手机和网页版没有这个菜单）：插件·技能·伙伴 → 添加 → 新建自定义连接器。填写连接器名称，类型下拉选 HTTP，把下面的地址粘贴进去，点「保存」，再在列表里点「去授权」。" },
        { id = "qwen", name = "千问办公", copy = MCP,
          body = "打开千问办公电脑版：扩展 → 连接器 → 添加 → 手动填写配置。类型选 Streamable HTTP，填写连接器名称，URL 粘贴下面的地址，点「添加」。按下一步完成授权，再到「已安装 → 自定义」打开开关。" },
        { id = "kimi", name = "Kimi 工作", copy = KIMI,
          body = "打开 Kimi 工作，新建任务，输入 /plugin，选「创建插件」。把下面整段话复制发过去，不用看懂也不用改。做好后到 插件 → 个人 → ForeverLink → 安装。打开授权页后按下一步操作。" },
      } },
      { id = "consent", head = "批准连接",
        body = "在 AI 里点连接后，按 Alt+Tab 切到浏览器。在授权页点「在这台电脑上批准」，核对角色和魔兽账号后，在本机页面点「允许并连接」，会自动回到 AI。" },
      { id = "approve", head = "批准没成功？用配对码",
        body = "在玩游戏的电脑上双击桌面上的 ForeverLink（旧版叫 ForeverLink Pairing）。若有「连接其他 AI」，先点它，再点「获取配对码」。回到 AI 打开的 ForeverLink 授权页粘贴，点「继续」，再点「允许读取」。" },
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
      { id = "download", head = "Download the ForeverLink helper", extraBodyHeight = 80,
        body = WHY.en .. "\nClick the box below and press Ctrl+C to copy the address. If WoW is fullscreen, press Alt+Tab. Open it in your browser, click “Download ForeverLinkSetup.exe”, then come back and click Next.", copy = SITE },
      { id = "install", head = "Install the helper and addon",
        body = "Double-click ForeverLinkSetup.exe from the site or GitHub. If warned, click More info, check the file name, then Run anyway. Click Agree and install or Install, then Open ForeverLink. Now fully quit and reopen WoW and log in." },
      { head = "Add ForeverLink", tabs = {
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
      { id = "consent", head = "Approve the connection",
        body = "After Connect in your AI, press Alt+Tab to see your browser. Click “Approve on this computer”. Check your character and WoW account, then click “Allow and connect” on the local page. You return to your AI automatically." },
      { id = "approve", head = "Approval didn’t work? Use a pairing code",
        body = "On your game computer, double-click ForeverLink (formerly ForeverLink Pairing). Click Connect another AI if shown, then Get pairing code. Paste it on the page your AI opened. Click Continue, then Allow read access." },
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

-- Keep the previous copyable instructions available when the Mac page offers the command.
local MAC_CMD = "curl -fsSL https://wowforeverlink.com/mac | bash"
local FALLBACK = {
  zh = {
    { id = "mac1", art = "terminal", head = "第 1 步：打开「终端」", extraBodyHeight = 36,
      body = WHY.zh .. "\n在 Mac 上同时按 Command 和空格，输入「终端」，回车打开。终端是 Mac 自带的程序。" },
    { id = "mac2", art = "command", head = "第 2 步：粘贴命令，回车",
      body = "点下面的输入框，按 Command+C 复制命令，粘贴到终端并回车，安装 ForeverLink 客户端和插件。安装完成、浏览器打开 ForeverLink 网页后，完全退出并重开魔兽世界，登录角色。", copy = MAC_CMD },
  },
  en = {
    { id = "mac1", art = "terminal", head = "Step 1: open Terminal", extraBodyHeight = 56,
      body = WHY.en .. "\nOn your Mac press Command and Space together, type Terminal and press Return. Terminal comes with every Mac." },
    { id = "mac2", art = "command", head = "Step 2: paste one line, press Return",
      body = "Click the box and press Command+C. Paste into Terminal and press Return. When ForeverLink opens in your browser, fully quit and reopen WoW. Log in to your character.", copy = MAC_CMD },
  },
}
TEXT.zh.macPages = {
  { id = "mac1", head = "在 Mac 上安装客户端", extraBodyHeight = 52, copy = SITE,
    body = WHY.zh .. "\n点下方地址，按 Command+C 复制。按 Command+Tab 切到浏览器，打开地址，按网页提示操作。若网页提供命令，点「复制命令」查看用法。" },
  { id = "mac2", head = "打开 ForeverLink",
    body = "按网页提示操作。若出现安装窗口，点「同意并安装」或「安装」，完成后点「打开 ForeverLink」。完全退出并重开魔兽世界：无限，登录角色。" },
}
TEXT.en.macPages = {
  { id = "mac1", head = "Get the Mac helper", extraBodyHeight = 80, copy = SITE,
    body = WHY.en .. "\nClick the address and press Command+C. Press Command+Tab to switch to your browser. Open the address and follow the page. If it offers a command, click Command help here." },
  { id = "mac2", head = "Open ForeverLink",
    body = "Follow the website. If an installer opens, click Agree and install or Install, then Open ForeverLink. Now fully quit and reopen WoW and log in to your character." },
}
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
  return type(ForeverLinkHelper) == "table" and ForeverLinkHelper.installed == true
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

local function inCombat()
  return InCombatLockdown and InCombatLockdown()
end

local function fit(f, width, height)
  local w = UIParent.GetWidth and UIParent:GetWidth()
  local h = UIParent.GetHeight and UIParent:GetHeight()
  if w and h and w > 32 and h > 32 then
    f:SetScale(math.min(1, (w - 24) / width, (h - 24) / height))
  end
end

local function version(s)
  if type(s) ~= "string" or #s > 20 then return end
  local a, b, c = s:match("^(%d+)%.(%d+)%.(%d+)$")
  if a and #a <= 6 and #b <= 6 and #c <= 6 then return s end
end

local function newer(candidate, installed)
  if not (version(candidate) and version(installed)) then return end
  local parts = installed:gmatch("%d+")
  for part in candidate:gmatch("%d+") do
    local a, b = tonumber(part), tonumber(parts())
    if a > b then return candidate end
    if a < b then return end
  end
end

local function versions()
  local metadata = (C_AddOns and C_AddOns.GetAddOnMetadata) or GetAddOnMetadata
  local current = metadata and version(metadata("ForeverLink", "Version"))
  local mark = helperInstalled() and ForeverLinkHelper or {}
  return current, version(mark.helper), newer(mark.latestAddon, current), newer(mark.latestHelper, mark.helper)
end

local function window(name, width, height, title)
  local ok, f = pcall(CreateFrame, "Frame", name, UIParent, "BasicFrameTemplateWithInset")
  if not ok then f = CreateFrame("Frame", name, UIParent, BackdropTemplateMixin and "BackdropTemplate" or nil) end
  f:SetSize(width, height)
  f:SetPoint("CENTER", 0, 0)
  f:SetFrameStrata("DIALOG")
  f:SetMovable(true)
  f:EnableMouse(true)
  f:SetClampedToScreen(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", function(self) if not inCombat() then self:StartMoving() end end)
  f:SetScript("OnDragStop", f.StopMovingOrSizing)
  if not ok then
    if f.SetBackdrop then
      f:SetBackdrop({ bgFile = "Interface\\DialogFrame\\UI-DialogBox-Background", edgeFile = "Interface\\DialogFrame\\UI-DialogBox-Border",
        tile = true, tileSize = 32, edgeSize = 32, insets = { left = 11, right = 12, top = 12, bottom = 11 } })
    end
    local close = CreateFrame("Button", nil, f, "UIPanelCloseButton")
    close:SetPoint("TOPRIGHT")
  end
  local caption = f:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
  caption:SetPoint("TOP", 0, -4)
  caption:SetText(title)
  table.insert(UISpecialFrames, name)
  return f
end

local function click(button, action)
  button:SetScript("OnClick", function(...)
    if not inCombat() then action(...) end
  end)
end

local panel, home
local function buildHome(zh)
  local f = window("ForeverLinkHome", 620, 402, "ForeverLink")
  local function picture(layer, path, x, y, w, h)
    local art = f:CreateTexture(nil, layer)
    art:SetSize(w, h)
    art:SetPoint("TOP", x, -y)
    if path then art:SetTexture(path) end
    return art
  end
  local function label(x, y, width, value, font)
    local s = f:CreateFontString(nil, "OVERLAY", font or "GameFontHighlightLarge")
    s:SetPoint("TOP", x, -y)
    s:SetWidth(width)
    s:SetJustifyH("CENTER")
    if value then s:SetText(value) end
    return s
  end
  picture("ARTWORK", MEDIA .. "home", 0, 31, 596, 182):SetTexCoord(0, 1, 0.18, 0.79)
  picture("ARTWORK", nil, 0, 31, 596, 182):SetColorTexture(0, 0, 0, 0.32)
  picture("ARTWORK", nil, 0, 127, 596, 86):SetColorTexture(0, 0, 0, 0.62)
  for _, y in ipairs({30, 213}) do
    picture("ARTWORK", nil, 0, y, 596, 1):SetColorTexture(0.78, 0.55, 0.22, 1)
  end
  for _, x in ipairs({-99, 99}) do
    picture("ARTWORK", nil, x - 11, 83, 86, 2):SetColorTexture(0.42, 0.96, 0.90, 1)
    label(x + 39, 75, 24, "→")
  end
  local portrait = picture("OVERLAY", "Interface\\Icons\\INV_Misc_QuestionMark", -198, 51, 64, 64)
  if SetPortraitTexture then SetPortraitTexture(portrait, "player") end
  picture("OVERLAY", MEDIA .. "computer", 0, 45, 80, 80)
  picture("OVERLAY", "Interface\\Icons\\Spell_Arcane_PortalIronForge", 198, 53, 60, 60)
  f.character = label(-198, 136, 188, nil, "GameFontNormalLarge")
  f.character:SetMaxLines(1)
  f.character:SetNonSpaceWrap(false)
  f.addon = label(-198, 167, 188)
  label(0, 136, 188, zh and "这台电脑" or "This computer", "GameFontNormalLarge")
  f.client = label(0, 167, 192)
  label(198, 136, 188, zh and "AI 应用" or "AI apps", "GameFontNormalLarge")
  label(198, 167, 188, zh and "ChatGPT 等" or "ChatGPT or others")
  f.detail = label(0, 230, 564)
  f.detail:SetSpacing(3)
  f.update = label(0, 281, 564, nil, "GameFontNormalLarge")
  f.update:SetSpacing(3)
  local divider = f:CreateTexture(nil, "ARTWORK")
  divider:SetSize(596, 1)
  divider:SetPoint("BOTTOM", 0, 90)
  divider:SetColorTexture(0.78, 0.55, 0.22, 1)
  local function action(x, icon, title, fn)
    local b = CreateFrame("Button", nil, f)
    b:SetSize(146, 74)
    b:SetPoint("BOTTOM", x, 12)
    local texture = b:CreateTexture(nil, "ARTWORK")
    texture:SetSize(40, 40)
    texture:SetPoint("TOP", 0, -4)
    texture:SetTexture("Interface\\Icons\\" .. icon)
    b:SetNormalFontObject("GameFontNormal")
    b:SetHighlightFontObject("GameFontHighlight")
    local caption = b:CreateFontString(nil, "OVERLAY", "GameFontNormal")
    caption:SetPoint("CENTER", 0, -22)
    b:SetFontString(caption)
    b:SetText(title)
    b:SetHighlightTexture("Interface\\Buttons\\ButtonHilight-Square", "ADD")
    click(b, fn)
    return b
  end
  f.guide = action(-219, "INV_Misc_Book_09", zh and "设置教程" or "Setup guide", function() ForeverLinkGuideShow("intro") end)
  f.ask = action(-73, "INV_Scroll_03", zh and "试试这些问题" or "Questions", function() ForeverLinkGuideShow("questions") end)
  f.reminders = action(73, "INV_Misc_PocketWatch_01", "", function(self)
    addon.hintsEnabled(not addon.hintsEnabled())
    self:SetText(f:ReminderText())
  end)
  function f:ReminderText()
    if addon.hintsEnabled() then return zh and "提醒：开" or "Reminders: on" end
    return zh and "提醒：关" or "Reminders: off"
  end
  f.settings = action(219, "Trade_Engineering", zh and "设置" or "Settings", function()
    if ForeverLinkOptionsOpen then f:Hide(); ForeverLinkOptionsOpen() end
  end)
  return f
end

local function showHome()
  local zh = text().lang == "zh"
  if panel then panel:Hide() end
  home = home or buildHome(zh)
  local current, helper, nextAddon, nextHelper = versions()
  home.character:SetText((UnitName and UnitName("player")) or (zh and "当前角色" or "Character"))
  home.character:SetFontObject("GameFontNormalLarge")
  local nameWidth = home.character.GetUnboundedStringWidth and home.character:GetUnboundedStringWidth()
  local scale = nameWidth and math.min(1, 184 / math.max(1, nameWidth)) or 1
  if scale < 1 then
    local font, size, flags = home.character:GetFont()
    if font then home.character:SetFont(font, math.floor(size * scale), flags) end
  end
  home.addon:SetText((zh and "插件 " or "Addon ") .. (current or "?"))
  home.client:SetText(helper and ((zh and "客户端 " or "Helper ") .. helper)
    or (helperInstalled() and (zh and "客户端已安装" or "Helper installed") or (zh and "未检测到客户端" or "Not detected")))
  home.reminders:SetText(home:ReminderText())
  local detail = zh and "双击桌面上的 ForeverLink（旧版叫 ForeverLink Pairing）\n查看上传状态和已连接的 AI。"
    or "Double-click ForeverLink (formerly ForeverLink Pairing) on your desktop to check uploads and connected AI apps."
  if not helperInstalled() then
    detail = zh and "在桌面找 ForeverLink（旧版叫 ForeverLink Pairing）。找不到就点下方「设置教程」。"
      or "Look for ForeverLink (formerly ForeverLink Pairing) on your desktop. If it’s missing, click Setup guide below."
  elseif not helper then
    detail = zh and "双击桌面上的 ForeverLink（旧版叫 ForeverLink Pairing）。旧版只显示配对页，新版首页可查看上传状态和已连接的 AI。"
      or "Double-click ForeverLink (formerly ForeverLink Pairing) on your desktop. Older helpers show only pairing. The new home shows uploads and connected AI apps."
  end
  home.detail:SetText(detail)
  local updates = {}
  if nextHelper then
    table.insert(updates, zh and ("客户端 " .. nextHelper .. "：退出游戏，在客户端首页点「怎么更新」，按提示操作。")
      or ("Helper " .. nextHelper .. ": quit WoW. Click How to update on the ForeverLink home page and follow the prompts."))
  end
  if nextAddon then
    local quit = nextHelper and "" or (zh and "退出游戏，" or "Quit WoW. ")
    table.insert(updates, zh and ("插件 " .. nextAddon .. "：" .. quit .. "在 CurseForge 选魔兽世界 → 无限 → ForeverLink → 更新，再重开游戏。")
      or ("Addon " .. nextAddon .. ": " .. quit .. "In CurseForge, choose World of Warcraft → Forever → ForeverLink → Update. Reopen WoW."))
  end
  home.update:SetShown(#updates > 0)
  home.update:SetText(table.concat(updates, "\n"))
  local top = 230 + (home.detail:GetStringHeight() or 44) + 10
  home.update:SetPoint("TOP", 0, -top)
  local updateHeight = #updates > 0 and (home.update:GetStringHeight() or 54 * #updates) or 0
  local height = math.max(402, top + updateHeight + 104)
  home:SetHeight(height)
  fit(home, 620, height)
  home:Show()
end

local function build()
  local t = text()
  local f = window("ForeverLinkGuide", W, H, t.title)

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
    click(tab, function() f.selectedTabs[f.page] = i; f:Render() end)
    f.tabs[i] = tab
  end

  f.art = f:CreateTexture(nil, "ARTWORK")
  f.art:SetSize(ART_W, ART_H)

  if t.otherAssistant then
    f.otherAssistant = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    f.otherAssistant:SetPoint("BOTTOMLEFT", 24, 80)
    f.otherAssistant:SetText(t.otherAssistant)
  end

  f.body = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightLarge")
  local font, _, flags = f.body:GetFont()
  if font then f.body:SetFont(font, 15, flags) end
  f.body:SetPoint("TOPLEFT", f.art, "BOTTOMLEFT", 0, -12)
  f.body:SetWidth(ART_W)
  f.body:SetJustifyH("LEFT")
  f.body:SetSpacing(3)
  f.body:SetNonSpaceWrap(true)

  local box = CreateFrame("EditBox", nil, f, "InputBoxTemplate")
  box:SetSize(380, 24)
  box:SetPoint("BOTTOMLEFT", 34, 52)
  box:SetAutoFocus(false)
  box:SetScript("OnTextChanged", function(self) if self.value and self:GetText() ~= self.value then self:SetText(self.value); self:HighlightText() end end)
  box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  box:SetScript("OnMouseUp", function(self) self:HighlightText() end)
  f:SetScript("OnHide", function() box:ClearFocus() end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus(); f:Hide() end)
  f.box = box
  f.hint = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  f.hint:SetPoint("LEFT", box, "RIGHT", 10, 0)
  f.hint:SetText(t.copy)

  -- Page 1 only, in the place of the copy box: try it before installing anything.
  f.copyForAI = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.copyForAI:SetSize(140, 24)
  f.copyForAI:SetPoint("BOTTOMLEFT", 24, 52)
  f.copyForAI:SetText(t.copyForAI)
  click(f.copyForAI, function() ForeverLinkCopyShow() end)

  -- Page 1 only. The first save needs a reload, which the game allows only on a click.
  f.client = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.client:SetSize(230, 24)
  f.client:SetPoint("BOTTOMRIGHT", -24, 52)
  f.client:SetScript("OnClick", function()
    if inCombat() then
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
  click(f.prev, function() f.page = math.max(1, f.page - 1); f:Render() end)

  f.next = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
  f.next:SetSize(120, 24)
  f.next:SetPoint("BOTTOMRIGHT", -24, 16)
  click(f.next, function()
    if f.page < #t.pages then
      f.page = f.page + 1
      f:Render()
    else
      ForeverLinkDB = ForeverLinkDB or {}
      ForeverLinkDB.guideDone = true
      ForeverLinkDB.homeSeen = true
      f:Hide()
    end
  end)

  if IsMacClient and IsMacClient() then
    f.fallback = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
    f.fallback:SetSize(150, 24)
    f.fallback:SetPoint("BOTTOMRIGHT", -24, 86)
    click(f.fallback, function() f.command = not f.command; f:Render() end)
  end
  f.dots = {}
  for i = 1, #t.pages do
    local dot = f:CreateTexture(nil, "OVERLAY")
    dot:SetSize(10, 10)
    dot:SetPoint("BOTTOM", f, "BOTTOM", (i - (#t.pages + 1) / 2) * 16, 22)
    f.dots[i] = dot
  end

  function f:Render()
    local page = t.pages[self.page]
    if self.fallback then
      if self.page == 1 then self.command = false end
      if self.command then page = FALLBACK[t.lang][self.page - 1] or page end
      self.fallback:SetShown(self.page == 2)
      self.fallback:SetText(self.command and (t.lang == "zh" and "返回网页安装" or "Website help")
        or (t.lang == "zh" and "复制命令" or "Command help"))
    end
    local tabs = page.tabs
    local selected = self.selectedTabs[self.page] or 1
    local item = tabs and tabs[selected] or page
    local tabCount = tabs and #tabs or 0
    local tabWidth = page.tabWidth or 96
    local perRow = page.tabsPerRow or TABS_PER_ROW
    local tabHeight = math.max(0, math.ceil(tabCount / perRow) - 1) * TAB_ROW_HEIGHT
    local unsaved = self.page == 1 and ForeverLinkUnsaved
    local lineHeight = (unsaved or page.id == "voice") and 24 or 0 -- one more wrapped line
    local height = H + (page.extraBodyHeight or 0) + lineHeight + (tabHeight > 0 and tabHeight + 18 or 0)
    if self.fallback and self.page == 2 then height = height + 36 end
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
    local bodyHeight = self.body:GetStringHeight()
    if bodyHeight then
      local footer = (self.fallback and self.page == 2 or self.page == CONNECT) and 120 or 88
      height = math.max(height, 92 + tabHeight + ART_H + 12 + bodyHeight + footer)
    end
    self:SetHeight(height)
    fit(self, W, height)
    self.box:ClearFocus()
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

  return f
end

local function show(page)
  if home then home:Hide() end
  panel = panel or build()
  panel.command = false
  panel.page = page or 1
  panel:Render()
  panel:Show()
end
-- With a page id (/flk ask passes "questions") it opens that page.
ForeverLinkGuideShow = function(id)
  if inCombat() then return end
  if not id and ForeverLinkDB and ForeverLinkDB.guideDone then return showHome() end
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

local function notify()
  local db = ForeverLinkDB
  if inCombat() or (IsInInstance and IsInInstance()) or not db or db.hintsOff then return end
  local _, helper, nextAddon, nextHelper = versions()
  local zh, changes = text().lang == "zh", {}
  if nextHelper and (not version(db.helperNotice) or newer(nextHelper, db.helperNotice)) then
    db.helperNotice = nextHelper
    table.insert(changes, (zh and "客户端 " or "helper ") .. nextHelper)
  end
  if nextAddon and (not version(db.addonNotice) or newer(nextAddon, db.addonNotice)) then
    db.addonNotice = nextAddon
    table.insert(changes, (zh and "插件 " or "addon ") .. nextAddon)
  end
  local line
  if #changes > 0 then
    line = (zh and "可更新：" or "Update available: ") .. table.concat(changes, zh and "、" or ", ")
      .. (zh and "。输入 /flk 查看。" or ". Type /flk for details.")
    db.homeSeen = true
  elseif helper and not db.homeSeen then
    db.homeSeen = true
    line = zh and "输入 /flk 查看新的角色和客户端状态页。" or "Type /flk for the new character and helper view."
  elseif not helperInstalled() and not db.nudged then
    db.nudged = true
    line = text().nudge
  end
  if line then print("|cff88ccffForeverLink|r " .. line) end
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
    if isLogin then notify() end
  else
    C_Timer.After(4, function()
      if not inCombat() and not done() then ForeverLinkGuideShow() end
    end)
  end
end)
