// Pages for wowforeverlink.com. Content is author-written HTML; nothing here comes from a request.
import {css} from './style.mjs'

export const SITE = 'https://wowforeverlink.com'
export const CLOUD = 'https://mcp.wowforeverlink.com'
export const MCP_URL = CLOUD + '/mcp'
export const PAIRING = 'http://127.0.0.1:47615'
// Game icons come from Wowhead's icon CDN, as in the README diagrams; they are not stored in this repository.
export const ICON_CDN = 'https://wow.zamimg.com'
const ICON = CLOUD + '/icon.png'
const REPO = 'https://github.com/hubeiqiao/foreverlink'
const ADDON = {
  curseforge: 'https://www.curseforge.com/wow/addons/foreverlink',
  wago: 'https://addons.wago.io/addons/foreverlink',
  wowi: 'https://www.wowinterface.com/downloads/info27374-ForeverLink.html',
}
const tile = (name, size = '') =>
  `<i class="tile${size ? ' ' + size : ''}"><span><img src="${ICON_CDN}/images/wow/icons/large/${name}.jpg" alt="" width="56" height="56" loading="lazy"></span></i>`
const workbuddyConfig = `{"mcpServers": {"foreverlink": {"type": "http", "url": "${MCP_URL}"}}}`
const kimiMessage = {
  en: `Turn the remote MCP server ${MCP_URL} into a personal plugin. Use the id foreverlink and the display name ForeverLink. The server signs in with standard MCP OAuth, so don't set a token or header. Validate it, then register it in my personal plugin marketplace.`,
  zh: `把远程 MCP 服务器 ${MCP_URL} 做成个人插件。id 用 foreverlink，显示名称用 ForeverLink。服务器使用标准 MCP OAuth 登录，不要设置 token 或 header。验证通过后，把它注册到我的个人插件市场。`,
}
const pre = text => `<pre>${text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre>`

const en = {
  lang: 'en', path: '/', other: {path: '/zh', label: '中文', lang: 'zh-CN'},
  title: 'ForeverLink: ask your AI assistant about your WoW Forever character',
  description: 'Read-only, live access to your own WoW Forever character for ChatGPT, Claude, WorkBuddy, Doubao, Qwen Work and Kimi.',
  nav: [['#connect', 'Connect'], ['#addon', 'Addon'], ['#data', 'Privacy']],
  hero: 'Ask your AI assistant about your own WoW Forever character, read-only and live.',
  cta: [['#start', 'Get started'], [REPO, 'GitHub']],
  answersTitle: 'What it answers',
  answers: [
    ['inv_chest_plate04', 'Gear and enchants'],
    ['inv_misc_bag_08', 'Bags and bank'],
    ['inv_misc_coin_01', 'Gold'],
    ['inv_scroll_03', 'Quests and attunements'],
    ['inv_misc_head_dragon_01', 'Raid readiness'],
    ['trade_engraving', 'Professions'],
    ['inv_misc_coin_02', 'Auctions'],
    ['inv_misc_bone_humanskull_01', 'Encounters'],
  ],
  startTitle: 'Get started',
  paths: [
    ['inv_misc_rune_01', 'With the addon', [
      `Install ForeverLink from <a href="${ADDON.curseforge}">CurseForge</a>, <a href="${ADDON.wago}">Wago</a> or <a href="${ADDON.wowi}">WoWInterface</a>.`,
      `Get <a href="${REPO}">ForeverLink</a> and run <code>npm run setup</code> (Windows: <code>Setup-ForeverLink.cmd</code>). Choose <strong>ForeverLink Cloud</strong>.`,
      'Log in, <code>/reload</code>, then connect your assistant.',
    ]],
    ['inv_misc_spyglass_02', 'No addon: the Armory', [
      'Connect your assistant.',
      'On the ForeverLink page, choose <strong>No addon? Use your Armory character</strong> and enter your name and surname.',
      'Gear, talents, stats and professions only. Bags, quests and live data need the addon.',
    ]],
  ],
  note: `Your linked browser shows your character and one button: <strong>Allow read access</strong>. Another browser? Open <code>${PAIRING}</code> and choose <strong>Link this browser</strong>.`,
  connectTitle: 'Connect your assistant',
  apps: [
    ['ChatGPT', [
      '<strong>Plugins</strong> → <strong>Add</strong> → <strong>Add custom MCP server</strong>. Needs a plan that allows custom MCP servers.',
      'Name <code>ForeverLink</code>, the server URL, <strong>OAuth</strong>. Create it, then <strong>Install</strong> and <strong>Connect</strong>.',
      '<strong>Allow read access</strong>, then type <code>@ForeverLink</code> in a new chat.',
    ]],
    ['Claude', [
      '<strong>Customize</strong> → <strong>Connectors</strong> → <strong>Add custom connector</strong>.',
      'Name <code>ForeverLink</code>, the server URL, <strong>Add</strong>, then <strong>Connect</strong>.',
      '<strong>Allow read access</strong>, then ask in a new chat.',
    ]],
    ['WorkBuddy', [
      '「专家·技能·连接器」 → 「自定义连接器」 → 「添加 MCP」, paste and 「保存」:' + pre(workbuddyConfig),
      '「信任」, then <strong>Allow read access</strong>. A green dot means connected.',
    ]],
    ['Doubao 豆包', [
      '「插件·技能·伙伴」 → 「添加」 → 「新建自定义连接器」.',
      'Name <code>ForeverLink</code>, HTTP, the server URL, 「保存」.',
      '「去授权」, then <strong>Allow read access</strong>. Ask in 「工作」 mode.',
    ]],
    ['Qwen Work 千问办公', [
      '「扩展」 → 「连接器」 → 「添加」 → 「手动填写配置」.',
      'Streamable HTTP, name <code>foreverlink</code>, the server URL, 「添加」.',
      'Choose <strong>Allow read access</strong> right away: Qwen Work waits only briefly.',
      'Switch <code>foreverlink</code> on under 「已安装」 → 「自定义」. It starts off.',
    ]],
    ['Kimi', [
      'In Kimi Work, start a new task, type <code>/plugin</code> and choose 「创建插件」.',
      'Send:' + pre(kimiMessage.en),
      '「插件」 → 「个人」 → ForeverLink → 「安装」, then <strong>Allow read access</strong>. A <code>127.0.0.1</code> page afterwards is normal.',
    ]],
  ],
  addonTitle: 'The addon',
  addonLead: 'Records your own character as you play and never acts in game. Gear, bags and quests update in seconds; bank, recipes and prices when you open them; other addons’ data after <code>/reload</code>.',
  commands: [
    ['/flk', 'Status and commands'],
    ['/flk sync', 'Send everything again'],
    ['/flk probe', 'Test the log channel'],
  ],
  addonMore: `<a href="${REPO}/blob/main/docs/ADDON-GUIDE.md">Addon guide</a>`,
  dataTitle: 'Your data',
  data: [
    ['inv_misc_lockbox_1', 'ForeverLink Cloud', `Stored on our Cloudflare account. No email or password. Deleted 90 days after your last upload. <a href="${CLOUD}/privacy">Privacy</a>`],
    ['inv_box_01', 'Your own Cloudflare', `Stays in your account. We never see it. <a href="${REPO}#self-hosted-cloudflare-setup">Self-host</a>`],
    ['inv_gizmo_02', 'Local only', `Runs on your computer for Claude Desktop, Codex and others. Nothing uploaded. <a href="${REPO}#local-client-setup">Local setup</a>`],
  ],
  footerNav: [[`${CLOUD}/privacy`, 'Privacy'], [`${CLOUD}/terms`, 'Terms'], [`${CLOUD}/support`, 'Support'], [REPO, 'GitHub']],
  footer: 'Unofficial fan project by Just Joe Technologies Inc., not affiliated with or endorsed by Blizzard Entertainment.',
}

const zh = {
  lang: 'zh-CN', path: '/zh', other: {path: '/', label: 'EN', lang: 'en'},
  title: 'ForeverLink：让 AI 助手读懂你的 WoW Forever 角色',
  description: '让 ChatGPT、Claude、WorkBuddy、豆包、千问办公和 Kimi 只读、实时地读取你自己的 WoW Forever 角色。',
  nav: [['#connect', '连接'], ['#addon', '插件'], ['#data', '隐私']],
  hero: '问你的 AI 助手关于你自己的 WoW Forever 角色，只读，实时。',
  cta: [['#start', '开始使用'], [REPO, 'GitHub']],
  answersTitle: '能回答什么',
  answers: [
    ['inv_chest_plate04', '装备和附魔'],
    ['inv_misc_bag_08', '背包和银行'],
    ['inv_misc_coin_01', '金币'],
    ['inv_scroll_03', '任务和进本资格'],
    ['inv_misc_head_dragon_01', '团本准备'],
    ['trade_engraving', '专业技能'],
    ['inv_misc_coin_02', '拍卖行'],
    ['inv_misc_bone_humanskull_01', '首领战'],
  ],
  startTitle: '开始使用',
  paths: [
    ['inv_misc_rune_01', '装插件', [
      `从 <a href="${ADDON.curseforge}">CurseForge</a>、<a href="${ADDON.wago}">Wago</a> 或 <a href="${ADDON.wowi}">WoWInterface</a> 安装 ForeverLink。`,
      `下载 <a href="${REPO}">ForeverLink</a>，运行 <code>npm run setup</code>（Windows 双击 <code>Setup-ForeverLink.cmd</code>），选 <strong>ForeverLink Cloud</strong>。`,
      '登录角色，<code>/reload</code>，然后连接 AI 助手。',
    ]],
    ['inv_misc_spyglass_02', '不装插件：英雄榜', [
      '连接 AI 助手。',
      '在 ForeverLink 页面选 <strong>没装插件？使用英雄榜角色</strong>，输入名字和姓氏。',
      '只有装备、天赋、属性和专业技能。背包、任务和实时数据需要插件。',
    ]],
  ],
  note: `已关联的浏览器会直接显示你的角色和一个按钮：<strong>允许读取</strong>。换了浏览器？打开 <code>${PAIRING}</code>，点 <strong>关联此浏览器</strong>。`,
  connectTitle: '连接 AI 助手',
  apps: [
    ['ChatGPT', [
      '<strong>Plugins</strong> → <strong>Add</strong> → <strong>Add custom MCP server</strong>。套餐需允许自定义 MCP 服务器。',
      '名称 <code>ForeverLink</code>，填服务器地址，认证选 <strong>OAuth</strong>。创建后点 <strong>Install</strong> 和 <strong>Connect</strong>。',
      '点 <strong>允许读取</strong>，新开对话输入 <code>@ForeverLink</code>。',
    ]],
    ['Claude', [
      '<strong>Customize</strong> → <strong>Connectors</strong> → <strong>Add custom connector</strong>。',
      '名称 <code>ForeverLink</code>，填服务器地址，<strong>Add</strong>，再 <strong>Connect</strong>。',
      '点 <strong>允许读取</strong>，新开对话直接问。',
    ]],
    ['WorkBuddy', [
      '「专家·技能·连接器」→「自定义连接器」→「添加 MCP」，粘贴后「保存」：' + pre(workbuddyConfig),
      '点「信任」，再点 <strong>允许读取</strong>。亮绿点就连好了。',
    ]],
    ['豆包', [
      '「插件·技能·伙伴」→「添加」→「新建自定义连接器」。',
      '名称 <code>ForeverLink</code>，传输类型 HTTP，填服务器地址，「保存」。',
      '点「去授权」，再点 <strong>允许读取</strong>。在「工作」模式里提问。',
    ]],
    ['千问办公', [
      '「扩展」→「连接器」→「添加」→「手动填写配置」。',
      '类型 Streamable HTTP，名称 <code>foreverlink</code>，填服务器地址，「添加」。',
      '尽快点 <strong>允许读取</strong>：千问办公等待授权的时间很短。',
      '在「已安装 → 自定义」里打开 <code>foreverlink</code> 的开关，它默认是关闭的。',
    ]],
    ['Kimi', [
      '在 Kimi Work 新建任务，输入 <code>/plugin</code>，选「创建插件」。',
      '发送：' + pre(kimiMessage.zh),
      '「插件」→「个人」→ ForeverLink →「安装」，再点 <strong>允许读取</strong>。之后跳到 <code>127.0.0.1</code> 是正常的。',
    ]],
  ],
  addonTitle: '插件',
  addonLead: '记录你自己的角色，从不在游戏里做任何操作。装备、背包和任务几秒内更新；银行、配方和价格在打开时更新；其他插件的数据在 <code>/reload</code> 后更新。',
  commands: [
    ['/flk', '状态和命令列表'],
    ['/flk sync', '重新发送全部数据'],
    ['/flk probe', '测试日志通道'],
  ],
  addonMore: `<a href="${REPO}/blob/main/docs/ADDON-GUIDE.zh-CN.md">插件使用指南</a>`,
  dataTitle: '你的数据',
  data: [
    ['inv_misc_lockbox_1', 'ForeverLink Cloud', '存在我们的 Cloudflare 账号上。不需要邮箱和密码。最后一次上传 90 天后删除。<a href="/zh/privacy">隐私政策</a>'],
    ['inv_box_01', '你自己的 Cloudflare', `只存在你的账号里，我们看不到。<a href="${REPO}/blob/main/README.zh-CN.md#自托管-cloudflare-设置">自托管</a>`],
    ['inv_gizmo_02', '只在本机', `在你的电脑上为 Claude Desktop、Codex 等运行，什么都不上传。<a href="${REPO}/blob/main/README.zh-CN.md#本地客户端设置">本地设置</a>`],
  ],
  footerNav: [['/zh/privacy', '隐私政策'], [`${CLOUD}/terms`, '服务条款'], [`${CLOUD}/support`, '帮助'], [REPO, 'GitHub']],
  footer: 'Just Joe Technologies Inc. 的非官方玩家项目，与暴雪娱乐无关，也未获其认可。',
}

export function page(t, body, {path, alternates = true, brand = true} = {}) {
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<meta name="description" content="${t.description}">
<meta name="theme-color" content="#100e0b">
<link rel="canonical" href="${SITE}${path}">
${alternates ? `<link rel="alternate" hreflang="en" href="${SITE}/">
<link rel="alternate" hreflang="zh-CN" href="${SITE}/zh">
<link rel="alternate" hreflang="x-default" href="${SITE}/">
` : ''}<link rel="icon" href="${CLOUD}/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="${CLOUD}/apple-touch-icon.png">
<link rel="preload" href="/fonts/cinzel.woff2" as="font" type="font/woff2" crossorigin>
<meta property="og:type" content="website">
<meta property="og:title" content="${t.title}">
<meta property="og:description" content="${t.description}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/hero.jpg">
<meta name="twitter:card" content="summary_large_image">
<style>${css}</style>
</head>
<body>
<header class="top"><div class="wrap">
  ${brand ? `<a class="brand" href="${t.path}"><img src="${ICON}" alt="" width="30" height="30">ForeverLink</a>` : '<span></span>'}
  <nav>${t.nav.map(([href, label]) => `<a class="hide" href="${href.startsWith('#') ? t.path + href : href}">${label}</a>`).join('')}<a href="${t.other.path}" hreflang="${t.other.lang}" lang="${t.other.lang}">${t.other.label}</a></nav>
</div></header>
${body}
<footer><div class="wrap">
  <nav>${t.footerNav.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</nav>
  <p>${t.footer}</p>
</div></footer>
</body>
</html>
`
}

const steps = list => `<ol>${list.map(item => `<li>${item}</li>`).join('')}</ol>`

export function home(t) {
  const body = `<main>
<section class="hero"><div class="wrap">
  <div class="mark"><img src="${ICON}" alt="" width="64" height="64"><span>ForeverLink</span></div>
  <h1>${t.hero}</h1>
  <div class="cta">${t.cta.map(([href, label], i) => `<a class="btn ${i ? 'ghost' : 'gold'}" href="${href}">${label}</a>`).join('')}</div>
</div></section>

<section id="answers"><div class="wrap">
  <h2>${t.answersTitle}</h2>
  <div class="grid answers">${t.answers.map(([icon, label]) => `<div>${tile(icon, 'lg')}<span>${label}</span></div>`).join('')}</div>
</div></section>

<section id="start"><div class="wrap">
  <h2>${t.startTitle}</h2>
  <div class="grid two">${t.paths.map(([icon, title, list]) => `
    <div class="card"><div class="head">${tile(icon)}<h3>${title}</h3></div>${steps(list)}</div>`).join('')}
  </div>
  <p class="note">${t.note}</p>
</div></section>

<section id="connect"><div class="wrap">
  <h2>${t.connectTitle}</h2>
  <div class="url"><code>${MCP_URL}</code></div>
  <div class="apps">${t.apps.map(([name, list], i) => `
    <details name="app"${i ? '' : ' open'}><summary>${name}</summary>${steps(list)}</details>`).join('')}
  </div>
</div></section>

<section id="addon"><div class="wrap">
  <h2>${t.addonTitle}</h2>
  <div class="card">
    <div class="head">${tile('inv_scroll_06')}<p>${t.addonLead}</p></div>
    <div class="cmds">${t.commands.map(([cmd, what]) => `<code>${cmd}</code><span>${what}</span>`).join('')}</div>
    <p class="more">${t.addonMore}</p>
  </div>
</div></section>

<section id="data"><div class="wrap">
  <h2>${t.dataTitle}</h2>
  <div class="grid three">${t.data.map(([icon, title, text]) => `
    <div class="card"><div class="head">${tile(icon)}<h3>${title}</h3></div><p>${text}</p></div>`).join('')}
  </div>
</div></section>
</main>`
  return page(t, body, {path: t.path, brand: false})
}

export const content = {en, zh}
export const pages = {
  '/': () => home(en),
  '/zh': () => home(zh),
}
