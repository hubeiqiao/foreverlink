-- In-game setup guide: one page per step, each with a picture, so a player who
-- has never used an AI assistant can follow it. Shown at login until finished.
-- Helper.lua is rewritten by the ForeverLink helper; the copy shipped here leaves
-- it unset until the first upload. Before that only the player knows whether the client is
-- installed, so the first page asks. With it installed, the guide starts at "connect your AI".

local _, addon = ...
addon = type(addon) == "table" and addon or {}
local china = addon.china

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
    body = "在 ChatGPT 网页版或桌面版新开对话，输入 @ 选 ForeverLink，再点语音按钮。回到游戏，问「" .. TALENT_QUESTION.zh .. "」" },
  en = { id = "voice", button = "Open the setup guide", head = "Talk to ChatGPT while you play",
    body = "In ChatGPT on the web or desktop, start a chat, type @ and pick ForeverLink, then click the voice button. Back in WoW, ask “" .. TALENT_QUESTION.en .. "”" },
}

local WHY = {
  zh = "插件不能联网，所以要靠 ForeverLink 客户端把数据交给 AI。它是开源的，你也可以全部自己部署，见 wowforeverlink.com 的「自部署」。",
  en = "Addons can’t go online, so the ForeverLink desktop app passes your data to the AI. It’s open source, and you can host everything yourself: see “Self-host” on wowforeverlink.com.",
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
    hasClient = "客户端已装好", save = "客户端已装好，读取我的角色", notYet = "还没装客户端",
    saveNote = "界面会重新载入几秒，客户端就能读到你的角色。",
    saveCombat = "ForeverLink：战斗中不能读取，脱战后再点。",
    addon = "插件已装好，正在记录", helper = "ForeverLink 客户端已装好",
    nudge = "继续设置：安装 ForeverLink 客户端（" .. SITE .. "），再在 AI 里连接。输入 /flk guide 看图文教程",
    pages = {
      { id = "intro", head = "让 AI 读懂你的角色",
        body = "让 AI 按你的专业、库存和行情分析该卖什么，也能复盘战斗、提升角色。\n插件不能上网，还要在这台电脑上装 ForeverLink 客户端，由它把角色数据传给 ChatGPT 或豆包。装好连上就能问，约需 5 分钟。AI 只读数据，不碰账号密码，也无法修改游戏。" },
      { id = "download", head = "下载 ForeverLink 客户端",
        body = WHY.zh .. "\n点一下下面的输入框，按 Ctrl+C 复制地址，全屏时按 Alt+Tab 切出去，在浏览器打开，点「下载 ForeverLinkSetup.exe」，再回来点「下一步」。", copy = SITE },
      { id = "install", head = "安装客户端和插件",
        body = "双击官网或 GitHub 下载的文件。若 Windows 提示，点「更多信息」，确认是 ForeverLinkSetup.exe，再点「仍要运行」。点「同意并安装」，然后点「打开 ForeverLink」。完全退出并重开魔兽世界：无限，登录角色，点教程里的「客户端已装好，读取我的角色」。" },
      { head = "在 AI 里添加 ForeverLink", tabs = {
        { id = "chatgpt", name = "ChatGPT", copy = CHATGPT,
          body = "先在浏览器登录 ChatGPT，再打开下面的地址，点 Connect（连接）。" },
        { id = "doubao", name = "豆包", copy = MCP,
          body = "打开豆包电脑版（手机和网页版没有这个菜单）：插件·技能·伙伴 → 添加 → 新建自定义连接器。填写连接器名称，类型下拉选 HTTP，把下方地址粘贴到输入框，点「保存」，再在列表里点「去授权」。" },
        { id = "qwen", name = "千问办公", copy = MCP,
          body = "打开千问办公电脑版：扩展 → 连接器 → 添加 → 手动填写配置。类型选 Streamable HTTP，填写连接器名称，URL 粘贴下面的地址，点「添加」。按下一步完成授权，再到「已安装 → 自定义」打开开关。" },
        { id = "kimi", name = "Kimi 工作", copy = KIMI,
          body = "打开 Kimi 工作，新建任务，输入 /plugin，选「创建插件」。把下面整段话复制发过去，不用看懂也不用改。做好后到 插件 → 个人 → ForeverLink → 安装。打开授权页后按下一步操作。" },
      } },
      { id = "consent", head = "批准连接",
        body = "在 AI 里点连接后，按 Alt+Tab 切到浏览器。会先后出现两页：第一页点「在这台电脑上批准」，第二页核对角色和魔兽账号，再点「允许并连接」，会自动回到 AI。" },
      { id = "approve", head = "批准没成功？用配对码",
        body = "在玩游戏的电脑上双击桌面上的 ForeverLink（旧版叫 ForeverLink Pairing）。若有「连接其他 AI」，先点它，再点「获取配对码」。回到 AI 打开的 ForeverLink 页面粘贴，点「继续」，再点「允许读取」。" },
      { id = "ask", head = "好了，直接问",
        body = "新开对话。ChatGPT 输入 @ 选择 ForeverLink，豆包选「工作」，千问办公开启连接器。试着问「" .. GEAR_QUESTION.zh .. "」" },
      { id = "questions", head = "试试这些问题", tabWidth = 98, tabsPerRow = 5, tabs = {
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
    hasClient = "App installed", save = "App installed: read my character", notYet = "Not installed",
    saveNote = "The interface reloads for a few seconds. Then the desktop app can read your character.",
    saveCombat = "ForeverLink: can't read your character in combat. Try again after combat.",
    addon = "Addon installed and recording", helper = "ForeverLink desktop app installed",
    nudge = "Finish setup: install the ForeverLink desktop app (" .. SITE .. "), then connect your AI. Type /flk guide for the picture guide",
    pages = {
      { id = "intro", head = "Let your AI read your character",
        body = "Find out what to sell from your professions, stock and prices, review your fights and improve your character.\nAddons can’t go online, so the ForeverLink desktop app on this computer passes your character’s data to ChatGPT. Setup takes about 5 minutes. Access is read-only. No password is needed, and the AI can’t change anything in the game." },
      { id = "download", head = "Download the ForeverLink desktop app",
        body = WHY.en .. "\nClick the box below and press Ctrl+C to copy the address. If WoW is fullscreen, press Alt+Tab. Open it in your browser, click “Download ForeverLinkSetup.exe”, then come back and click Next.", copy = SITE },
      { id = "install", head = "Install the desktop app and addon",
        body = "Double-click ForeverLinkSetup.exe from the site or GitHub. If warned, click More info, check the file name, then Run anyway. Click Agree and install, then Open ForeverLink. Now fully quit and reopen WoW, log in and click “App installed: read my character” in this guide." },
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
        body = "After Connect in your AI, press Alt+Tab to see your browser. Two pages open in turn. On the first, click “Approve on this computer”. On the second, check your character and WoW account, then click “Allow and connect”. You return to your AI automatically." },
      { id = "approve", head = "Approval didn’t work? Use a pairing code",
        body = "On your game computer, double-click ForeverLink (formerly ForeverLink Pairing). Click Connect another AI if shown, then Get pairing code. Paste it on the page your AI opened. Click Continue, then Allow read access." },
      { id = "ask", head = "Done. Just ask",
        body = "Start a new chat. In ChatGPT, type @ and pick ForeverLink. Ask “" .. GEAR_QUESTION.en .. "”" },
      { id = "questions", head = "Try these questions", tabWidth = 98, tabsPerRow = 5, tabs = {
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
    { id = "mac1", art = "terminal", head = "第 1 步：打开「终端」",
      body = WHY.zh .. "\n在 Mac 上同时按 Command 和空格，输入「终端」，回车打开。终端是 Mac 自带的程序。" },
    { id = "mac2", art = "command", head = "第 2 步：粘贴命令，回车",
      body = "点下面的输入框，按 Command+C 复制命令，粘贴到终端并回车，安装 ForeverLink 客户端和插件。安装完成、浏览器打开 ForeverLink 网页后，完全退出并重开魔兽世界，登录角色。", copy = MAC_CMD },
  },
  en = {
    { id = "mac1", art = "terminal", head = "Step 1: open Terminal",
      body = WHY.en .. "\nOn your Mac press Command and Space together, type Terminal and press Return. Terminal comes with every Mac." },
    { id = "mac2", art = "command", head = "Step 2: paste one line, press Return",
      body = "Click the box and press Command+C. Paste into Terminal and press Return. When ForeverLink opens in your browser, fully quit and reopen WoW. Log in to your character.", copy = MAC_CMD },
  },
}
TEXT.zh.macPages = {
  { id = "mac1", head = "在 Mac 上安装客户端", copy = SITE,
    body = WHY.zh .. "\n点下方地址，按 Command+C 复制。按 Command+Tab 切到浏览器，打开地址，按网页提示操作。若网页提供命令，点「复制命令」查看用法。" },
  { id = "mac2", head = "打开 ForeverLink",
    body = "按网页提示操作。若出现安装窗口，点「同意并安装」，完成后点「打开 ForeverLink」。完全退出并重开魔兽世界：无限，登录角色，点教程里的「客户端已装好，读取我的角色」。" },
}
TEXT.en.macPages = {
  { id = "mac1", head = "Get the Mac helper", copy = SITE,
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

-- An addon update brings an empty Helper.lua, and the game reads it only at login or /reload. So an empty one proves
-- nothing until three logins in a row find it.
local function helperKnown()
  return helperInstalled() or (ForeverLinkDB and (tonumber(ForeverLinkDB.helperSeen) or 0) > 0) or false
end

local function rememberHelper(isLogin)
  if not ForeverLinkDB then return end
  if helperInstalled() then ForeverLinkDB.helperSeen = 3
  elseif isLogin and helperKnown() then ForeverLinkDB.helperSeen = ForeverLinkDB.helperSeen - 1 end
end

-- The player said the client is installed ("resume" until the guide reopens after the save).
local function hasClient()
  return helperKnown() or (ForeverLinkDB and ForeverLinkDB.guideClient)
end

function ForeverLinkGuideText()
  local t = text()
  return {
    addon = CHECK .. t.addon, helper = helperKnown() and (CHECK .. t.helper) or t.nudge,
    voice = VOICE[t.lang], feedback = FEEDBACK[t.lang], combat = COMBAT[t.lang], mcp = MCP, copy = t.copy, lang = t.lang,
    questions = QUESTIONS[t.lang], installed = helperKnown(),
  }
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

-- QuestFrameTemplates.xml, ItemTextFrame.xml and QUEST_TEMPLATE_DETAIL in QuestInfo.lua.
-- Keep the illustration at its authored 2:1 size. Only the reading area scrolls.
local CONNECT, ART_W, ART_H = 4, 512, 256
local PAD, GAP, SECTION, BUTTON = 10, 5, 15, 22
local TOP, FOOT, EDGE, BASE = 62, 28, 6, 4
local MARGIN, GUTTER = 25, 31 -- ItemTextFrame text inset and room for a scroll bar
local W = ART_W + MARGIN + GUTTER
local ui = {
  gap = GAP, pad = PAD, section = SECTION, button = BUTTON,
  top = TOP, foot = FOOT, edge = EDGE, base = BASE, margin = MARGIN,
}
addon.questUI = ui

local function inCombat()
  return InCombatLockdown and InCombatLockdown()
end

function ui.atlas(texture, key)
  if not (C_Texture and C_Texture.GetAtlasInfo and texture.SetAtlas) then return false end
  local ok, info = pcall(C_Texture.GetAtlasInfo, key)
  if not ok or not info then return false end
  local applied, result = pcall(texture.SetAtlas, texture, key)
  return applied and result ~= false
end

local function solid(parent, r, g, b)
  local bg = parent:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(r, g, b, 1)
end

function ui.control(kind, parent, template)
  local ok, control = pcall(CreateFrame, kind, nil, parent, template)
  if ok and control then return control end
  control = CreateFrame(kind, nil, parent)
  if kind == "EditBox" then
    control:SetFontObject("GameFontHighlight")
    solid(control, 0.1, 0.08, 0.06)
  else
    control:SetNormalFontObject("GameFontNormal")
    control:SetHighlightFontObject("GameFontHighlight")
    solid(control, 0.35, 0.06, 0.03)
    if kind == "CheckButton" then
      local check = control:CreateTexture(nil, "ARTWORK")
      check:SetAllPoints()
      check:SetTexture("Interface\\Buttons\\UI-CheckBox-Check")
      control:SetCheckedTexture(check)
    end
  end
  return control
end

function ui.label(parent, font, width, align)
  local s = parent:CreateFontString(nil, "OVERLAY", font)
  if width then s:SetWidth(width) end
  s:SetJustifyH(align or "LEFT")
  return s
end

local function click(button, action)
  button:SetScript("OnClick", function(...)
    if not inCombat() then action(...) end
  end)
end

function ui.action(parent, width, title, action)
  local b = ui.control("Button", parent, "UIPanelButtonTemplate")
  b:SetSize(width, BUTTON)
  b:SetText(title)
  if action then click(b, action) end
  return b
end

function ui.scroll(parent, name)
  local ok, scroll = pcall(CreateFrame, "ScrollFrame", name, parent, "UIPanelScrollFrameTemplate")
  if not ok or not scroll then
    scroll = CreateFrame("ScrollFrame", name, parent)
    scroll:EnableMouseWheel(true)
    scroll:SetScript("OnMouseWheel", function(self, delta)
      if inCombat() then return end
      self:SetVerticalScroll(math.max(0, math.min(self:GetVerticalScrollRange(), self:GetVerticalScroll() - delta * 40)))
    end)
  end
  scroll.scrollBarHideable = true
  if type(scroll.ScrollBar) == "table" then scroll.ScrollBar:Hide() end
  return scroll
end

function ui.window(name, width, height, title, compact)
  local f
  for _, template in ipairs(compact and { "BasicFrameTemplateWithInset" } or { "ButtonFrameTemplate", "BasicFrameTemplateWithInset" }) do
    local ok, frame = pcall(CreateFrame, "Frame", name, UIParent, template)
    if ok and frame then f = frame; break end
  end
  if not f then
    f = CreateFrame("Frame", name, UIParent)
    solid(f, 0.13, 0.1, 0.07)
    local close = ui.action(f, BUTTON, "X")
    close:SetScript("OnClick", function() f:Hide() end) -- closing must also work in combat
    close:SetPoint("TOPRIGHT")
  end
  f:SetSize(width, height)
  f:SetPoint("CENTER", 0, 0)
  f:SetFrameStrata("DIALOG")
  f:SetToplevel(true)
  f:SetMovable(true)
  f:EnableMouse(true)
  f:SetClampedToScreen(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", function(self) if not inCombat() then self:StartMoving() end end)
  f:SetScript("OnDragStop", f.StopMovingOrSizing)
  if type(f.TitleContainer) == "table" and f.SetTitle then
    f:SetTitle(title)
  else
    local caption = f.TitleText
    if type(caption) ~= "table" then caption = ui.label(f, "GameFontNormal") end
    caption:SetPoint("TOP", 0, -6)
    caption:SetText(title)
  end
  if type(f.PortraitContainer) == "table" and f.SetPortraitToUnit then
    pcall(f.SetPortraitToUnit, f, "player")
  end
  table.insert(UISpecialFrames, name)
  if not compact then
    local paper = f:CreateTexture(nil, "ARTWORK")
    paper:SetPoint("TOPLEFT", 7, -TOP)
    paper:SetPoint("BOTTOMRIGHT", -9, FOOT)
    if not ui.atlas(paper, "QuestBG-Parchment") then paper:SetColorTexture(0.88, 0.78, 0.57, 1) end
    f.paper = paper
  end
  return f
end

local function pageWindow(name, title)
  local f = ui.window(name, W, 496, title)
  local scroll = ui.scroll(f, name .. "Scroll")
  scroll:SetPoint("TOPLEFT", MARGIN - PAD, -TOP)
  scroll:SetPoint("BOTTOMRIGHT", -GUTTER, FOOT)
  local content = CreateFrame("Frame", nil, scroll)
  content:SetSize(ART_W + PAD, 1)
  scroll:SetScrollChild(content)
  f.content = content
  function f:Fit(bottom)
    local height = math.ceil(bottom + PAD)
    local screen = UIParent.GetHeight and UIParent:GetHeight()
    content:SetHeight(height)
    self:SetHeight(math.min(height + TOP + FOOT, screen and screen - 2 * PAD or math.huge))
    scroll:SetVerticalScroll(0)
  end
  return f
end

-- If only a few glyphs spill onto the last line, move more words with them.
-- Keep the client font and the original copy text, even for shared questions.
function ui.wrap(label, value, width)
  label:SetWidth(width)
  label:SetText(value)
  local length = label.GetUnboundedStringWidth and label:GetUnboundedStringWidth()
  if length and length > width and length < width * 1.4 then
    label:SetWidth(math.floor(width * 0.85))
  end
end

local function put(label, y, value)
  label:SetPoint("TOPLEFT", PAD, -y)
  ui.wrap(label, value, ART_W)
  return y + math.ceil(label:GetStringHeight() or 0)
end

-- The portal on the right is part of our own landscape. Keep the captions in
-- live font strings, including the first guide page, so they follow the locale.
local function journey(parent, zh, intro)
  local scene = CreateFrame("Frame", nil, parent)
  local function picture(layer, x, y, w, h)
    local art = scene:CreateTexture(nil, layer)
    art:SetSize(w, h)
    art:SetPoint("TOP", x, -y)
    return art
  end
  local landscape = picture("BACKGROUND", 0, 0, ART_W, 1)
  landscape:SetTexture(MEDIA .. "home")
  local portrait = picture("ARTWORK", -170, SECTION, 62, 62)
  if SetPortraitTexture then pcall(SetPortraitTexture, portrait, "player") end
  picture("ARTWORK", 0, PAD, 72, 72):SetTexture(MEDIA .. "computer")
  for _, x in ipairs({-85, 85}) do
    local link = picture("ARTWORK", x, 36, 96, 20)
    if not ui.atlas(link, "perks-divider-short") then
      link:SetTexture("Interface\\QuestFrame\\UI-HorizontalBreak")
      link:SetVertexColor(1, 0.82, 0.45)
    end
  end
  local band = SECTION + 62 + PAD
  local shade = picture("BORDER", 0, band, ART_W, 1)
  shade:SetColorTexture(0, 0, 0, 0.65)
  local function caption(x, value)
    local label = ui.label(scene, "GameFontNormalLarge", 166, "CENTER")
    label:SetPoint("TOP", x, -band - GAP)
    label:SetText(value)
    return label
  end
  scene.character = caption(-170, zh and "你的角色" or "Your character")
  caption(0, zh and "这台电脑" or "This computer")
  local ai = caption(170, intro and "ChatGPT" or (zh and "ChatGPT 等 AI" or "ChatGPT or other AI"))
  function scene:Layout(y)
    local h = band + GAP + math.max(self.character:GetStringHeight() or 0, ai:GetStringHeight() or 0) + GAP
    self:SetSize(ART_W, h)
    self:SetPoint("TOPLEFT", PAD, -y)
    landscape:SetHeight(h)
    landscape:SetTexCoord(0, 1, 0.08, 0.08 + h / ART_H)
    shade:SetHeight(h - band)
    return y + h
  end
  return scene
end

local panel, home
local function buildHome(zh)
  local f = pageWindow("ForeverLinkHome", "ForeverLink")
  f.addon = ui.label(f, "GameFontNormal")
  f.addon:SetPoint("TOPLEFT", 68, -35)
  f.client = ui.label(f, "GameFontNormal")
  f.client:SetPoint("TOPRIGHT", -MARGIN, -35)
  f.scene = journey(f.content, zh)
  f.character = f.scene.character
  f.character:SetNonSpaceWrap(true)
  f.head = ui.label(f.content, "QuestTitleFont", ART_W)
  f.detail = ui.label(f.content, "QuestFont", ART_W)
  f.updateHead = ui.label(f.content, "QuestTitleFont", ART_W)
  f.update = ui.label(f.content, "QuestFont", ART_W)
  f.addonUpdate = ui.label(f.content, "QuestFont", ART_W)
  f.divider = f.content:CreateTexture(nil, "ARTWORK")
  f.divider:SetTexture("Interface\\QuestFrame\\UI-HorizontalBreak")
  f.divider:SetSize(256, 32)
  local function action(index, title, fn)
    local width = (W - 2 * EDGE - 3 * GAP) / 4
    local b = ui.action(f, width, title, fn)
    b:SetPoint("BOTTOMLEFT", EDGE + index * (width + GAP), BASE)
    return b
  end
  f.guide = action(0, zh and "设置教程" or "Setup guide", function() ForeverLinkGuideShow("intro") end)
  f.ask = action(1, zh and "试试这些问题" or "Questions", function() ForeverLinkGuideShow("questions") end)
  f.reminders = action(2, "", function(self)
    addon.hintsEnabled(not addon.hintsEnabled())
    self:SetText(f:ReminderText())
  end)
  function f:ReminderText()
    if addon.hintsEnabled() then return zh and "提醒：开" or "Reminders: on" end
    return zh and "提醒：关" or "Reminders: off"
  end
  f.settings = action(3, zh and "设置" or "Settings", function()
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
  home.addon:SetText((zh and "插件 " or "Addon ") .. (current or "?"))
  home.client:SetText(helper and ((zh and "客户端 " or "Desktop app ") .. helper)
    or (helperInstalled() and (zh and "客户端已安装" or "Desktop app installed"))
    or (helperKnown() and (zh and "客户端：待刷新" or "Desktop app: type /reload") or (zh and "未检测到客户端" or "Desktop app: not found")))
  home.reminders:SetText(home:ReminderText())
  local heading = zh and "上传状态和已连接的 AI" or "Uploads and connected AI apps"
  local detail = zh and "双击桌面上的 ForeverLink 查看详情。旧版叫 ForeverLink Pairing。"
    or "Double-click ForeverLink on your desktop. Look for ForeverLink Pairing if you have an older version."
  if not helperInstalled() and helperKnown() then
    heading = zh and "输入 /reload 刷新客户端状态" or "Type /reload to check the desktop app"
    detail = zh and "插件刚更新过。刷新后还是这样，就双击桌面上的 ForeverLink，等一分钟再输入 /reload。"
      or "The addon was just updated. If this page stays the same, double-click ForeverLink on your desktop, wait a minute and type /reload again."
  elseif not helperInstalled() then
    heading = zh and "查找客户端" or "Find the desktop app"
    detail = zh and "在桌面找 ForeverLink（旧版叫 ForeverLink Pairing）。没找到就点下方的「设置教程」。"
      or "Look for ForeverLink or the older ForeverLink Pairing on your desktop. If neither is there, click Setup guide below."
  elseif not helper then
    heading = zh and "旧版客户端" or "Older desktop app"
    detail = zh and "双击桌面上的 ForeverLink（旧版叫 ForeverLink Pairing）。旧版只能配对，新版可在首页查看上传状态和已连接的 AI。"
      or "Double-click ForeverLink on your desktop. The older ForeverLink Pairing only shows the pairing page. The new home shows uploads and connected AI apps."
  end
  local y = home.scene:Layout(PAD)
  y = put(home.head, y + PAD, heading)
  y = put(home.detail, y + GAP, detail)
  home.update:SetShown(nextHelper ~= nil)
  home.addonUpdate:SetShown(nextAddon ~= nil)
  home.updateHead:SetShown(nextHelper ~= nil or nextAddon ~= nil)
  home.divider:SetShown(nextHelper ~= nil or nextAddon ~= nil)
  if nextHelper or nextAddon then
    home.divider:SetPoint("CENTER", home.content, "TOP", 0, -y - SECTION / 2)
    y = put(home.updateHead, y + SECTION, zh and "可用更新" or "Available updates")
  end
  if nextHelper then
    y = put(home.update, y + GAP, zh and ("客户端 " .. nextHelper .. "：退出游戏，在客户端首页点「更新」，按提示操作。")
      or ("Desktop app " .. nextHelper .. ": quit WoW. Click Update on the ForeverLink home page and follow the prompts."))
  end
  if nextAddon then
    local quit = nextHelper and "" or (zh and "退出游戏，" or "Quit WoW. ")
    y = put(home.addonUpdate, y + GAP, zh and ("插件 " .. nextAddon .. "：" .. quit .. "在 CurseForge 选魔兽世界 → 无限 → ForeverLink → 更新，再重开游戏。")
      or ("Addon " .. nextAddon .. ": " .. quit .. "In CurseForge, choose World of Warcraft → Forever → ForeverLink → Update. Reopen WoW."))
  end
  home:Fit(y)
  home:Show()
end

local function build()
  local t = text()
  local zh = t.lang == "zh"
  local f = pageWindow("ForeverLinkGuide", t.title)
  local pageArea = f.content
  f.status = ui.label(f, "GameFontGreen")
  f.status:SetPoint("TOPLEFT", 68, -35)
  f.progress = ui.label(f, "GameFontNormal")
  f.head = ui.label(pageArea, "QuestTitleFont", ART_W)
  f.scene = journey(pageArea, zh, true)
  f.example = ui.label(pageArea, "QuestFont", ART_W)
  f.art = pageArea:CreateTexture(nil, "ARTWORK")
  f.art:SetSize(ART_W, ART_H)
  f.paragraphs = {}
  f.body = ui.label(pageArea, "QuestFont", ART_W)
  f.paragraphs[1] = f.body
  if t.otherAssistant then f.otherAssistant = ui.label(pageArea, "QuestFont", ART_W) end

  local maxTabs = 0
  for _, page in ipairs(t.pages) do
    if page.tabs then maxTabs = math.max(maxTabs, #page.tabs) end
  end
  f.tabs, f.selectedTabs = {}, {}
  for i = 1, maxTabs do
    f.tabs[i] = ui.action(pageArea, 96, "", function() f.selectedTabs[f.page] = i; f:Render() end)
  end

  local box = ui.control("EditBox", pageArea, "InputBoxTemplate")
  box:SetSize(350, BUTTON)
  box:SetFontObject("GameFontHighlight")
  box:SetAutoFocus(false)
  box:SetScript("OnTextChanged", function(self) if self.value and self:GetText() ~= self.value then self:SetText(self.value); self:HighlightText() end end)
  box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
  box:SetScript("OnMouseUp", function(self) self:HighlightText() end)
  f:SetScript("OnHide", function() box:ClearFocus() end)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus(); f:Hide() end)
  f.box = box
  f.hint = ui.label(pageArea, "QuestFont")
  f.hint:SetPoint("LEFT", box, "RIGHT", PAD, 0)
  f.hint:SetText(t.copy)

  f.copyForAI = ui.action(pageArea, 140, t.copyForAI, function() ForeverLinkCopyShow() end)
  -- The first save needs a reload, which the game allows only on a click.
  f.client = ui.action(pageArea, 230, "")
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

  f.prev = ui.action(f, 120, t.prev, function() f.page = math.max(1, f.page - 1); f:Render() end)
  f.prev:SetPoint("BOTTOMLEFT", EDGE, BASE)
  f.next = ui.action(f, 120, "", function()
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
  f.next:SetPoint("BOTTOMRIGHT", -EDGE, BASE)
  if IsMacClient and IsMacClient() then
    f.fallback = ui.action(f, 150, "", function() f.command = not f.command; f:Render() end)
    f.fallback:SetPoint("BOTTOM", 0, BASE)
  end

  function f:Render()
    local page = t.pages[self.page]
    if self.fallback then
      if self.page == 1 then self.command = false end
      if self.command then page = FALLBACK[t.lang][self.page - 1] or page end
      self.fallback:SetShown(self.page == 2)
      self.fallback:SetText(self.command and (zh and "返回网页安装" or "Website help")
        or (zh and "复制命令" or "Command help"))
    end
    local tabs = page.tabs
    local selected = self.selectedTabs[self.page] or 1
    local item = tabs and tabs[selected] or page
    local first = self.page == 1
    local unsaved = first and ForeverLinkUnsaved
    self.progress:SetText(self.page .. " / " .. #t.pages)
    local status = first and t.addon or (self.page == CONNECT and helperKnown() and t.helper)
    self.status:SetText(status and (CHECK .. status) or "")
    self.progress:ClearAllPoints()
    if status then self.progress:SetPoint("TOPRIGHT", -MARGIN, -35)
    else self.progress:SetPoint("TOP", 20, -35) end
    local y = put(self.head, PAD, page.head) + GAP
    local perRow = page.tabsPerRow or 4
    local x = PAD
    for i, tab in ipairs(self.tabs) do
      local entry = tabs and tabs[i]
      tab:SetShown(entry ~= nil)
      if entry then
        if i > 1 and (i - 1) % perRow == 0 then x, y = PAD, y + BUTTON + GAP end
        local width = entry.width or page.tabWidth or 96
        tab:SetSize(width, BUTTON)
        tab:SetPoint("TOPLEFT", x, -y)
        x = x + width + GAP
        tab:SetText(entry.name)
        if i == selected then tab:LockHighlight() else tab:UnlockHighlight() end
      end
    end
    if tabs then y = y + BUTTON + GAP end
    self.scene:SetShown(first)
    self.example:SetShown(first)
    self.art:SetShown(not first)
    if first then
      y = self.scene:Layout(y)
      y = put(self.example, y + GAP, zh and "@ForeverLink 我的装备里，哪几件没附魔？\n有两件装备没附魔：手套和靴子。"
        or "@ForeverLink Which pieces of my gear have no enchant?\nTwo pieces have no enchant: gloves and boots.")
    else
      self.art:SetPoint("TOPLEFT", PAD, -y)
      self.art:SetTexture(MEDIA .. (item.art or page.art or item.id) .. "-" .. t.lang)
      y = y + ART_H
    end
    local count = 0
    for paragraph in (unsaved and item.body .. "\n" .. t.saveNote or item.body):gmatch("[^\n]+") do
      count = count + 1
      local label = self.paragraphs[count] or ui.label(pageArea, "QuestFont", ART_W)
      self.paragraphs[count] = label
      label:SetShown(true)
      y = put(label, y + PAD, paragraph)
    end
    for i = count + 1, #self.paragraphs do self.paragraphs[i]:SetShown(false) end
    if self.otherAssistant then
      self.otherAssistant:SetShown(self.page == CONNECT)
      if self.page == CONNECT then y = put(self.otherAssistant, y + PAD, t.otherAssistant) end
    end
    box:ClearFocus()
    box.value = item.copy
    box:SetShown(item.copy ~= nil)
    self.hint:SetShown(item.copy ~= nil)
    if item.copy then
      box:SetPoint("TOPLEFT", PAD + GAP, -y - PAD)
      box:SetText(item.copy)
      box:SetCursorPosition(0)
      y = y + PAD + BUTTON
    end
    local canCopy = first and ForeverLinkCopyShow ~= nil
    local canSave = first and (ForeverLinkUnsaved or not helperKnown()) and true or false
    self.copyForAI:SetShown(canCopy)
    self.client:SetShown(canSave)
    self.client:SetText(ForeverLinkUnsaved and t.save or t.hasClient)
    if canCopy or canSave then
      self.copyForAI:SetPoint("TOPLEFT", PAD, -y - PAD)
      self.client:SetPoint("TOPRIGHT", 0, -y - PAD)
      y = y + PAD + BUTTON
    end
    self.prev:SetShown(self.page > 1)
    self.next:SetText(self.page == #t.pages and t.finish or (first and not hasClient() and t.notYet) or t.next)
    self:Fit(y)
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
    table.insert(changes, (zh and "客户端 " or "desktop app ") .. nextHelper)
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
    line = zh and "输入 /flk 查看新的角色和客户端状态页。" or "Type /flk for the new character and desktop app view."
  elseif not helperKnown() and not db.nudged then
    db.nudged = true
    line = text().nudge
  end
  if line then print("|cff88ccffForeverLink|r " .. line) end
end

local watcher = CreateFrame("Frame")
watcher:RegisterEvent("PLAYER_ENTERING_WORLD")
watcher:SetScript("OnEvent", function(_, _, isLogin)
  rememberHelper(isLogin)
  -- A /reload stays quiet, except after the first save or right after the helper was installed: then the
  -- guide continues at step 3.
  local resume = ForeverLinkDB and ForeverLinkDB.guideClient == "resume"
  if resume then ForeverLinkDB.guideClient = true end
  if isLogin == false and (done() or not (resume or helperKnown())) then return end
  watcher:UnregisterEvent("PLAYER_ENTERING_WORLD")
  if done() then
    if isLogin then notify() end
  else
    C_Timer.After(4, function()
      if not inCombat() and not done() then ForeverLinkGuideShow() end
    end)
  end
end)
