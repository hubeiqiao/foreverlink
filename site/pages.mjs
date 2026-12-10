// Pages for wowforeverlink.com. Content is author-written HTML; nothing here comes from a request.
import {css} from './style.mjs'

export const SITE = 'https://wowforeverlink.com'
export const CLOUD = 'https://mcp.wowforeverlink.com'
export const MCP_URL = CLOUD + '/mcp'
export const PAIRING = 'http://127.0.0.1:47615'
const ICON = CLOUD + '/icon.png'
const REPO = 'https://github.com/hubeiqiao/foreverlink'
const ADDON = {
  curseforge: 'https://www.curseforge.com/wow/addons/foreverlink',
  wago: 'https://addons.wago.io/addons/foreverlink',
  wowi: 'https://www.wowinterface.com/downloads/info27374-ForeverLink.html',
}
const url = `<code>${MCP_URL}</code>`
const workbuddyConfig = `{
  "mcpServers": {
    "foreverlink": {"type": "http", "url": "${MCP_URL}"}
  }
}`
const kimiMessage = {
  en: `Turn the remote MCP server ${MCP_URL} into a personal plugin. Use the id foreverlink and the display name ForeverLink. The server signs in with standard MCP OAuth, so don't set a token or header. Validate it, then register it in my personal plugin marketplace.`,
  zh: `把远程 MCP 服务器 ${MCP_URL} 做成个人插件。id 用 foreverlink，显示名称用 ForeverLink。服务器使用标准 MCP OAuth 登录，不要设置 token 或 header。验证通过后，把它注册到我的个人插件市场。`,
}
const pre = text => `<pre>${text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre>`

const en = {
  lang: 'en', path: '/', other: {path: '/zh', label: '中文', lang: 'zh-CN'},
  title: 'ForeverLink: ask your AI assistant about your WoW Forever character',
  description: 'ForeverLink gives ChatGPT, Claude, WorkBuddy, Doubao, Qwen Work and Kimi read-only, live access to your own WoW Forever character: gear, bags, gold, quests, raid readiness, professions and encounters.',
  nav: [['#answers', 'What it answers'], ['#start', 'Get started'], ['#connect', 'Connect'], ['#addon', 'Addon'], ['#data', 'Your data']],
  hero: 'Ask your AI assistant about your own WoW Forever character, read-only and live.',
  cta: [['#start', 'Get started'], [REPO, 'GitHub']],
  answersTitle: 'What it can answer',
  answers: [
    ['Gear and enchants', 'Which of my slots still have no enchant?'],
    ['Bags and bank', 'Do I have enough reagents across my bags and bank?'],
    ['Gold', 'Where did I earn the most gold per hour this week?'],
    ['Quests and attunements', 'Which quests can I turn in right now?'],
    ['Raid readiness', 'Am I ready for Onyxia’s Lair?'],
    ['Professions', 'What can I craft and sell for a profit?'],
    ['Encounters', 'How much did my pet add on the last boss?'],
  ],
  startTitle: 'Get started',
  paths: [
    ['With the addon', [
      `Install the ForeverLink addon from <a href="${ADDON.curseforge}">CurseForge</a>, <a href="${ADDON.wago}">Wago</a> or <a href="${ADDON.wowi}">WoWInterface</a>.`,
      `Download ForeverLink from <a href="${REPO}">GitHub</a>. On Windows, double-click <code>Setup-ForeverLink.cmd</code>. On macOS or Linux, install Node.js 22.12+ and Python 3.10+, then run <code>npm ci</code> and <code>npm run setup</code>.`,
      'Choose <strong>ForeverLink Cloud</strong>. Setup installs the companion, starts it at sign-in and links your default browser.',
      'Log into your character, type <code>/reload</code>, then connect your assistant below.',
    ]],
    ['No addon: the Armory', [
      'Connect your assistant below.',
      'On the ForeverLink page, choose <strong>No addon? Use your Armory character</strong>, enter your character’s name and surname and pick US or EU.',
      'Check the character it found and choose <strong>Allow read access</strong>.',
      'You get gear, enchants, talents, stats and professions from the official Armory, which updates after you log out. Bags, bank, quests and live data need the addon.',
    ]],
  ],
  band: `Setup links your default browser to your account, so when an assistant opens ForeverLink there, the page shows your character and one button: <strong>Allow read access</strong>. For another browser or device, open <strong>ForeverLink Pairing</strong> at <code>${PAIRING}</code> (setup puts a shortcut on your desktop) and choose <strong>Link this browser</strong>, or use a pairing code. One code connects up to six assistants within 30 minutes.`,
  connectTitle: 'Connect your assistant',
  connectLead: `Every assistant uses the same server URL: ${url}`,
  apps: [
    ['ChatGPT', 'ChatGPT on the web, on a plan or workspace that allows custom MCP servers.', [
      'Open <strong>Plugins</strong> or <strong>Apps</strong> and choose <strong>Add</strong> → <strong>Add custom MCP server</strong>.',
      'Name it <code>ForeverLink</code>, paste the server URL and choose <strong>OAuth</strong>. Leave the advanced OAuth settings alone.',
      'Tick <strong>I understand and want to continue</strong> and create it. Choose <strong>Install</strong> if offered, then <strong>Connect</strong>.',
      'On the ForeverLink page, check your character and choose <strong>Allow read access</strong>.',
      'In a new chat, type <code>@ForeverLink</code> and ask.',
    ]],
    ['Claude', 'Claude on the web or the desktop app.', [
      'Open <strong>Customize</strong> → <strong>Connectors</strong> and choose <strong>Add custom connector</strong>.',
      'Name it <code>ForeverLink</code>, paste the server URL and choose <strong>Add</strong>.',
      'Choose <strong>Connect</strong>. On the ForeverLink page, choose <strong>Allow read access</strong>.',
      'In a new chat, ask about your character. Allow ForeverLink’s tools the first time Claude uses them.',
    ]],
    ['WorkBuddy', 'WorkBuddy desktop app.', [
      'Open 「专家·技能·连接器」 (Experts · Skills · Connectors) and choose 「自定义连接器」 (Custom connectors) at the top right.',
      `Choose 「添加 MCP」 (Add MCP), paste this and choose 「保存」 (Save):${pre(workbuddyConfig)}`,
      'Choose 「信任」 (Trust) next to <code>foreverlink</code>. Your browser opens the ForeverLink page: choose <strong>Allow read access</strong>.',
      'Back in WorkBuddy, a green dot next to <code>foreverlink</code> means it’s connected.',
    ]],
    ['Doubao 豆包', 'Doubao desktop app, asking in Work mode (「工作」).', [
      'In the sidebar choose 「插件·技能·伙伴」 (Plugins · Skills · Partners), then 「添加」 (Add) at the top right.',
      'Choose 「新建自定义连接器」 (New custom connector).',
      'Name it <code>ForeverLink</code>, keep the transport on HTTP, paste the server URL and choose 「保存」 (Save).',
      'When Doubao says the connector needs authorization, choose 「去授权」 (Authorize). On the ForeverLink page, choose <strong>Allow read access</strong>.',
      'Check that ForeverLink is switched on under 「管理」→「连接器」 (Manage → Connectors), then ask in 「工作」 mode.',
    ]],
    ['Qwen Work 千问办公', 'Qwen Work desktop app.', [
      'In the sidebar under 「扩展」 (Extensions), choose 「连接器」 (Connectors), then 「添加」 (Add) at the top right.',
      'Choose 「手动填写配置」 (Fill in manually).',
      'Pick Streamable HTTP, name it <code>foreverlink</code>, paste the server URL and choose 「添加」 (Add).',
      'Your browser opens the ForeverLink page. Choose <strong>Allow read access</strong> right away: Qwen Work only waits briefly.',
      'Under 「已安装」→「自定义」 (Installed → Custom), switch <code>foreverlink</code> on. It starts off.',
      'In a new task, open the connector button at the bottom left of the message box and check that <code>foreverlink</code> is on.',
    ]],
    ['Kimi', 'Kimi desktop app in Kimi Work, on an Apple-silicon Mac or Windows.', [
      'Choose <strong>Work</strong> at the top left, then 「新建任务」 (New task).',
      'Type <code>/plugin</code> and choose 「创建插件」 (Plugin Builder).',
      `Send this message:${pre(kimiMessage.en)}`,
      'Open 「插件」→「个人」 (Plugins → Personal), open ForeverLink and choose 「安装」 (Install).',
      'On the ForeverLink page, choose <strong>Allow read access</strong>. The page then moves to <code>127.0.0.1</code>: that is Kimi receiving the sign-in. Go back to Kimi.',
      'In a new task, type <code>/Forever</code>, pick ForeverLink and ask.',
    ]],
  ],
  connectAfter: `Each guide in more detail: <a href="${REPO}/blob/main/docs/CHATGPT.md">ChatGPT</a> · <a href="${REPO}#readme">README</a> · <a href="${REPO}/blob/main/README.zh-CN.md#国服与国内-ai-应用">Chinese apps</a>`,
  addonTitle: 'The addon',
  addonLead: 'The ForeverLink addon records your own character as you play: gear, bags, bank, gold, quests, professions, reputation, talents, loot, boss encounters and your auction house visits. It reads through the normal addon API and never acts on your character or the auction house.',
  refreshTitle: 'When answers update',
  refresh: [
    ['Gear, bags, gold, quests, buffs', '1–3 seconds'],
    ['Bank, recipes, auction prices', 'When you open the bank, the profession window or the auction house'],
    ['Completed quests and other addons’ data', 'After <code>/reload</code> or logout, within 5 minutes'],
  ],
  commandsTitle: 'Commands',
  commands: [
    ['<code>/flk</code>', 'Version, commands, chat and combat log status'],
    ['<code>/flk sync</code>', 'Send everything again now'],
    ['<code>/flk probe</code>', 'Test which log files receive records'],
    ['<code>/flk pad 25</code>', 'Restore the default log padding if answers lag'],
  ],
  addonAfter: `<a href="${REPO}/blob/main/docs/ADDON-GUIDE.md">Full addon guide</a> with everything it records and troubleshooting.`,
  dataTitle: 'Your data',
  dataLead: 'Every connection is read-only and limited to your own account. Where your character data is stored depends on how you set it up.',
  data: [
    ['ForeverLink Cloud', [
      'Run by Just Joe Technologies Inc. Your character records are stored on our Cloudflare account.',
      'No email, password or Blizzard login. Deleted 90 days after your last upload, or right away with <code>--delete-cloud-account</code>.',
      `<a href="${CLOUD}/privacy">Privacy policy</a> · <a href="${CLOUD}/terms">Terms</a>`,
    ]],
    ['Your own Cloudflare', [
      'Deploy the same Worker to your own free Cloudflare account. Your data stays there and never reaches us, so our privacy policy does not apply.',
      'You decide retention and deletion.',
      `<a href="${REPO}#self-hosted-cloudflare-setup">Self-hosted setup</a>`,
    ]],
    ['Local only', [
      'Claude Desktop, Claude Code, Codex, Cursor and Gemini CLI can run ForeverLink on your computer. Nothing is uploaded anywhere.',
      `<a href="${REPO}#local-client-setup">Local setup</a>`,
    ]],
  ],
  dataAfter: 'In every setup, the assistant you connect receives the answers it asks for, under its own privacy policy. The addon never records chat text or other players’ names.',
  footerNav: [[`${CLOUD}/privacy`, 'Privacy'], [`${CLOUD}/terms`, 'Terms'], [`${CLOUD}/support`, 'Support'], [REPO, 'GitHub']],
  footer: 'Unofficial fan project by Just Joe Technologies Inc., not affiliated with or endorsed by Blizzard Entertainment.',
}

const zh = {
  lang: 'zh-CN', path: '/zh', other: {path: '/', label: 'English', lang: 'en'},
  title: 'ForeverLink：让 AI 助手读懂你的 WoW Forever 角色',
  description: 'ForeverLink 让 ChatGPT、Claude、WorkBuddy、豆包、千问办公和 Kimi 只读、实时地读取你自己的 WoW Forever 角色：装备、背包、金币、任务、团本准备、专业技能和首领战。',
  nav: [['#answers', '能问什么'], ['#start', '开始使用'], ['#connect', '连接助手'], ['#addon', '插件'], ['#data', '你的数据']],
  hero: '问你的 AI 助手关于你自己的 WoW Forever 角色，只读，实时。',
  cta: [['#start', '开始使用'], [REPO, 'GitHub']],
  answersTitle: '能回答什么',
  answers: [
    ['装备和附魔', '我哪些部位还没附魔？'],
    ['背包和银行', '背包加银行里的材料够不够？'],
    ['金币', '这周在哪里每小时赚得最多？'],
    ['任务和进本资格', '现在有哪些任务可以交？'],
    ['团本准备', '我能去奥妮克希亚的巢穴了吗？'],
    ['专业技能', '现在做什么卖了能赚钱？'],
    ['首领战', '上一个首领我的宠物打了多少伤害？'],
  ],
  startTitle: '开始使用',
  paths: [
    ['装插件', [
      `从 <a href="${ADDON.curseforge}">CurseForge</a>、<a href="${ADDON.wago}">Wago</a> 或 <a href="${ADDON.wowi}">WoWInterface</a> 安装 ForeverLink 插件。`,
      `从 <a href="${REPO}">GitHub</a> 下载 ForeverLink。Windows 双击 <code>Setup-ForeverLink.cmd</code>；macOS 或 Linux 先装 Node.js 22.12+ 和 Python 3.10+，再运行 <code>npm ci</code> 和 <code>npm run setup</code>。`,
      '选择 <strong>ForeverLink Cloud</strong>。向导会安装伴侣程序、设置开机登录后自动启动，并关联你的默认浏览器。',
      '登录角色，输入 <code>/reload</code>，然后按下面的步骤连接 AI 助手。',
    ]],
    ['不装插件：英雄榜', [
      '按下面的步骤连接 AI 助手。',
      '在 ForeverLink 页面选择 <strong>没装插件？使用英雄榜角色</strong>，输入角色的名字和姓氏，选美服或欧服。',
      '确认找到的角色，点 <strong>允许读取</strong>。',
      '可以读到官方英雄榜上的装备、附魔、天赋、属性和专业技能，英雄榜在你下线后更新。背包、银行、任务和实时数据需要插件。',
    ]],
  ],
  band: `向导会把你的默认浏览器关联到账号。之后 AI 助手在这个浏览器里打开 ForeverLink 时，页面会显示你的角色和一个按钮：<strong>允许读取</strong>。换了浏览器或设备时，打开 <strong>ForeverLink Pairing</strong>（<code>${PAIRING}</code>，向导会在桌面放一个快捷方式），点 <strong>关联此浏览器</strong>，或者 <strong>改用配对码</strong>。一个配对码 30 分钟内最多连接六个助手。`,
  connectTitle: '连接你的 AI 助手',
  connectLead: `所有助手都用同一个服务器地址：${url}`,
  apps: [
    ['ChatGPT', 'ChatGPT 网页版，套餐或工作区需允许自定义 MCP 服务器。', [
      '打开 <strong>Plugins</strong> 或 <strong>Apps</strong>，选择 <strong>Add</strong> → <strong>Add custom MCP server</strong>。',
      '名称填 <code>ForeverLink</code>，粘贴服务器地址，认证选 <strong>OAuth</strong>，高级 OAuth 设置保持默认。',
      '勾选 <strong>I understand and want to continue</strong> 并创建。如果出现 <strong>Install</strong> 就点它，再点 <strong>Connect</strong>。',
      '在 ForeverLink 页面确认是你的角色，点 <strong>允许读取</strong>。',
      '新开对话，输入 <code>@ForeverLink</code> 再提问。',
    ]],
    ['Claude', 'Claude 网页版或桌面版。', [
      '打开 <strong>Customize</strong> → <strong>Connectors</strong>，选择 <strong>Add custom connector</strong>。',
      '名称填 <code>ForeverLink</code>，粘贴服务器地址，点 <strong>Add</strong>。',
      '点 <strong>Connect</strong>，在 ForeverLink 页面点 <strong>允许读取</strong>。',
      '新开对话直接问你的角色。Claude 第一次调用 ForeverLink 的工具时，点允许。',
    ]],
    ['WorkBuddy', 'WorkBuddy 电脑版。', [
      '打开「专家·技能·连接器」，点右上角「自定义连接器」。',
      `点「添加 MCP」，粘贴下面的配置，再点「保存」：${pre(workbuddyConfig)}`,
      '在 <code>foreverlink</code> 旁边点「信任」，浏览器会打开 ForeverLink 页面，点 <strong>允许读取</strong>。',
      '回到 WorkBuddy，<code>foreverlink</code> 旁边亮绿点就连好了。',
    ]],
    ['豆包', '豆包电脑版，在「工作」模式里提问。', [
      '在左侧选择「插件·技能·伙伴」，再点右上角「添加」。',
      '选择「新建自定义连接器」。',
      '服务器名称填 <code>ForeverLink</code>，传输类型保持 HTTP，服务器 URL 粘贴上面的地址，点「保存」。',
      '豆包提示「连接器需要授权」时，点「去授权」，在 ForeverLink 页面点 <strong>允许读取</strong>。',
      '在「管理 → 连接器」里确认 ForeverLink 的开关是打开的，然后在「工作」模式里提问。',
    ]],
    ['千问办公', '千问办公电脑版。', [
      '在左侧「扩展」下选择「连接器」，再点右上角「添加」。',
      '选择「手动填写配置」。',
      '服务器类型选 Streamable HTTP，名称填 <code>foreverlink</code>，服务器地址粘贴上面的地址，点「添加」。',
      '浏览器会打开 ForeverLink 页面，请尽快点 <strong>允许读取</strong>：千问办公等待授权的时间很短。',
      '在「已安装 → 自定义」里打开 <code>foreverlink</code> 的开关，它默认是关闭的。',
      '新建任务时，点输入框左下角的连接器按钮，确认 <code>foreverlink</code> 已打开。',
    ]],
    ['Kimi', 'Kimi 电脑版的 Kimi Work，需要 Apple 芯片的 Mac 或 Windows。', [
      '在左上角选择「Work」，再点「新建任务」。',
      '在输入框输入 <code>/plugin</code>，选择「创建插件」。',
      `发送下面这段话：${pre(kimiMessage.zh)}`,
      '打开「插件」，切到「个人」，点进 ForeverLink，再点「安装」。',
      '在 ForeverLink 页面点 <strong>允许读取</strong>。之后页面会跳到 <code>127.0.0.1</code>，这是 Kimi 在本机接收授权结果，属于正常情况，回到 Kimi 即可。',
      '新建任务，输入 <code>/Forever</code> 选择 ForeverLink，然后提问。',
    ]],
  ],
  connectAfter: `更详细的说明：<a href="${REPO}/blob/main/docs/CHATGPT.zh-CN.md">ChatGPT</a> · <a href="${REPO}/blob/main/README.zh-CN.md">README</a> · <a href="${REPO}/blob/main/README.zh-CN.md#国服与国内-ai-应用">国内 AI 应用</a>`,
  addonTitle: '插件',
  addonLead: 'ForeverLink 插件在你游戏时记录你自己的角色：装备、背包、银行、金币、任务、专业技能、声望、天赋、拾取、首领战和你的拍卖行操作。它只用正常的插件 API 读取，从不操作你的角色或拍卖行。',
  refreshTitle: '什么时候更新',
  refresh: [
    ['装备、背包、金币、任务、增益', '1–3 秒'],
    ['银行、配方、拍卖价格', '打开银行、专业窗口或拍卖行时'],
    ['已完成任务和其他插件的数据', '<code>/reload</code> 或下线后，5 分钟内'],
  ],
  commandsTitle: '命令',
  commands: [
    ['<code>/flk</code>', '版本、命令列表、聊天和战斗记录状态'],
    ['<code>/flk sync</code>', '立刻重新发送全部数据'],
    ['<code>/flk probe</code>', '测试哪些日志文件收到记录'],
    ['<code>/flk pad 25</code>', '回答延迟时恢复默认日志填充'],
  ],
  addonAfter: `<a href="${REPO}/blob/main/docs/ADDON-GUIDE.zh-CN.md">插件完整指南</a>：记录的全部内容和常见问题。`,
  dataTitle: '你的数据',
  dataLead: '每个连接都是只读的，而且只能读你自己的账号。数据存在哪里，取决于你选的设置方式。',
  data: [
    ['ForeverLink Cloud', [
      '由 Just Joe Technologies Inc. 运营，你的角色数据存储在我们的 Cloudflare 账号上。',
      '不需要邮箱、密码或暴雪账号。最后一次上传 90 天后自动删除，也可以随时用 <code>--delete-cloud-account</code> 立即删除。',
      `<a href="/zh/privacy">隐私政策</a> · <a href="${CLOUD}/terms">服务条款（英文）</a>`,
    ]],
    ['你自己的 Cloudflare', [
      '把同一个 Worker 部署到你自己的免费 Cloudflare 账号。数据只存在你的账号里，我们收不到，我们的隐私政策也不适用。',
      '保存多久、何时删除，由你决定。',
      `<a href="${REPO}/blob/main/README.zh-CN.md#自托管-cloudflare-设置">自托管设置</a>`,
    ]],
    ['只在本机', [
      'Claude Desktop、Claude Code、Codex、Cursor 和 Gemini CLI 可以在你自己的电脑上运行 ForeverLink，什么都不上传。',
      `<a href="${REPO}/blob/main/README.zh-CN.md#本地客户端设置">本地设置</a>`,
    ]],
  ],
  dataAfter: '无论哪种方式，你连接的 AI 助手都会收到它请求的回答，并按它自己的隐私政策处理。插件从不记录聊天内容或其他玩家的名字。',
  footerNav: [['/zh/privacy', '隐私政策'], [`${CLOUD}/terms`, '服务条款'], [`${CLOUD}/support`, '帮助'], [REPO, 'GitHub']],
  footer: 'Just Joe Technologies Inc. 的非官方玩家项目，与暴雪娱乐无关，也未获其认可。',
}

const head = (t, body, {path, alternates = true} = {}) => `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<meta name="description" content="${t.description}">
<meta name="theme-color" content="#110c07">
<link rel="canonical" href="${SITE}${path}">
${alternates ? `<link rel="alternate" hreflang="en" href="${SITE}/">
<link rel="alternate" hreflang="zh-CN" href="${SITE}/zh">
<link rel="alternate" hreflang="x-default" href="${SITE}/">` : ''}
<link rel="icon" href="${CLOUD}/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="${CLOUD}/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:title" content="${t.title}">
<meta property="og:description" content="${t.description}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${ICON}">
<meta name="twitter:card" content="summary">
<style>${css}</style>
</head>
<body>
<div class="wrap">
<header class="top">
  <a class="brand" href="${t.path}"><img src="${ICON}" alt="" width="34" height="34"><span>ForeverLink</span></a>
  <nav>${t.nav.map(([href, label]) => `<a href="${href.startsWith('#') ? t.path + href : href}">${label}</a>`).join('')}<a class="lang" href="${t.other.path}" hreflang="${t.other.lang}" lang="${t.other.lang}">${t.other.label}</a></nav>
</header>
${body}
<footer>
  <nav>${t.footerNav.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</nav>
  <p>${t.footer}</p>
</footer>
</div>
</body>
</html>
`

const steps = list => `<ol class="steps">${list.map(item => `<li>${item}</li>`).join('')}</ol>`

export function home(t) {
  const body = `<main>
<section class="hero">
  <div class="sigil"><img src="${ICON}" alt="ForeverLink" width="76" height="76"></div>
  <h1>${t.hero}</h1>
  <div class="cta">${t.cta.map(([href, label], i) => `<a class="btn ${i ? 'ghost' : 'gold'}" href="${href}">${label}</a>`).join('')}</div>
</section>

<section id="answers">
  <h2>${t.answersTitle}</h2>
  <div class="grid answers">${t.answers.map(([title, ask]) => `
    <div class="frame"><h3>${title}</h3><p>${ask}</p></div>`).join('')}
  </div>
</section>

<section id="start">
  <h2>${t.startTitle}</h2>
  <div class="grid two">${t.paths.map(([title, list]) => `
    <div class="frame"><h3>${title}</h3>${steps(list)}</div>`).join('')}
  </div>
  <div class="frame band"><p>${t.band}</p></div>
</section>

<section id="connect">
  <h2>${t.connectTitle}</h2>
  <p class="lead">${t.connectLead}</p>
  <div class="grid apps">${t.apps.map(([name, need, list]) => `
    <div class="frame"><h3>${name}</h3><p class="need">${need}</p>${steps(list)}</div>`).join('')}
  </div>
  <p class="after">${t.connectAfter}</p>
</section>

<section id="addon">
  <h2>${t.addonTitle}</h2>
  <p class="lead">${t.addonLead}</p>
  <div class="grid two">
    <div class="frame"><h3>${t.refreshTitle}</h3><table>${t.refresh.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table></div>
    <div class="frame"><h3>${t.commandsTitle}</h3><table>${t.commands.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table></div>
  </div>
  <p class="after">${t.addonAfter}</p>
</section>

<section id="data">
  <h2>${t.dataTitle}</h2>
  <p class="lead">${t.dataLead}</p>
  <div class="grid three">${t.data.map(([title, lines]) => `
    <div class="frame"><h3>${title}</h3>${lines.map(line => `<p>${line}</p>`).join('')}</div>`).join('')}
  </div>
  <p class="after">${t.dataAfter}</p>
</section>
</main>`
  return head(t, body, {path: t.path})
}

export const content = {en, zh}
export const pages = {
  '/': () => home(en),
  '/zh': () => home(zh),
}
export {head}
