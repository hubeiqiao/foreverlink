// Web setup follows the cloud consent and local helper labels.
import {player} from './player.mjs'

export const macCommand = 'curl -fsSL https://wowforeverlink.com/mac | bash'

const copyLabels = {
  en: {copy: 'Copy', copied: 'Copied', shortcuts: 'custom instructions', url: 'server URL', mac: 'Mac install command', deploy: 'Cloudflare deploy commands', upload: 'companion upload commands', source: 'local setup commands', stdio: 'local MCP configuration'},
  zh: {copy: '复制', copied: '已复制', shortcuts: '自定义指令', url: '服务器地址', mac: 'Mac 安装命令', name: '连接器名称', kimi: 'Kimi 插件提示词', json: 'WorkBuddy JSON 配置', deploy: 'Cloudflare 部署命令', upload: 'ForeverLink 客户端上传命令', source: '本地安装命令', stdio: '本地 MCP 配置'},
}
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')

export function copyValue(lang, kind, value, format = '') {
  const labels = copyLabels[lang]
  const text = escapeText(value)
  const pre = format === 'pre' || format === 'scroll-pre'
  const wrapper = pre || format === 'guide-prompt' ? 'div' : 'span'
  const content = pre ? `<pre${format === 'scroll-pre' ? ' tabindex="0"' : ''}>${text}</pre>`
    : format === 'guide-prompt' ? `<p class="guide-prompt">${text}</p>`
    : `<code${format ? ` class="${format}"` : ''}${kind === 'url' ? ' tabindex="0"' : ''}>${text}</code>`
  return `<${wrapper} class="copy-value copy-${kind}${format === 'guide-code' ? ' copy-guide-code' : ''}">${content}<button type="button" class="copy-button" aria-label="${labels.copy} ${labels[kind]}" data-copied="${labels.copied}" hidden><span aria-live="polite">${labels.copy}</span></button></${wrapper}>`
}

export function copyUrl(lang, label, url) {
  return `<div class="url"><small>${label}</small>${copyValue(lang, 'url', url)}</div>`
}

export const auctionQuestion = {en: 'What should I sell today?', zh: '今天拍卖行挂什么最赚？'}

// ForeverLink's listing in the ChatGPT plugin directory.
export const CHATGPT_LISTING = 'https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa'

export const chatgptSetup = {
  en: {
    requirement: 'Plugin access depends on your ChatGPT plan and region. If you can’t connect, use Claude instead.',
    steps: [
      `Sign in to ChatGPT in your browser, then open <a href="${CHATGPT_LISTING}" rel="noopener">ForeverLink in ChatGPT</a>.`,
      'Click <strong>Connect</strong>.',
    ],
    voiceTitle: 'Use ChatGPT Voice',
    voiceSteps: [
      '<a href="#app-chatgpt">Connect ForeverLink in ChatGPT</a>.',
      'In a new chat, type <code>@</code> and choose <strong>ForeverLink</strong>.',
      'Tap the <strong>Voice</strong> button next to the message box.',
      `Ask as you play, “${auctionQuestion.en}”`,
    ],
  },
  zh: {
    requirement: 'ChatGPT 插件能否使用取决于你的套餐和地区。连不上的话，可以用豆包或 Claude。',
    steps: [
      `先在浏览器登录 ChatGPT，再打开 <a href="${CHATGPT_LISTING}" rel="noopener">ForeverLink 插件</a>。`,
      '点 <strong>Connect</strong>（连接）。',
    ],
    voiceTitle: '用 ChatGPT 语音提问',
    voiceSteps: [
      '<a href="#app-chatgpt">在 ChatGPT 里连接 ForeverLink</a>。',
      '新开一个对话，输入 <code>@</code>，选择 <strong>ForeverLink</strong>。',
      '点输入框旁的<strong>语音按钮</strong>。',
      `边玩边问「${auctionQuestion.zh}」`,
    ],
  },
}

// The plugin film with its chapters, after the last setup step of the guide. Times are seconds in the film.
const film = {
  en: {
    title: 'See how to <em>connect and ask</em>',
    chapters: [[0, 'Craft for steady gold'], [14, 'Connect ChatGPT'], [34, 'Review a wipe'], [43, 'Tier 0.5 quests'], [50, 'Ask by voice'], [63, 'What your AI can read']],
  },
  zh: {
    title: '看看<em>怎么连、怎么问</em>',
    chapters: [[0, '做什么能稳定赚钱'], [14, '连接 ChatGPT'], [34, '复盘灭团'], [43, 'T0.5 任务'], [50, '边玩边用语音问'], [63, 'AI 能读到什么']],
  },
}
export function filmBlock(lang) {
  const {title, chapters} = film[lang]
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  return `<div class="block voice film">
    <div class="block-text"><h2 class="block-title">${title}</h2></div>
    ${player(lang, {plugin: true, cls: 'plugin-film'})}
    <ol class="chapters" hidden>${chapters.map(([at, name]) => `<li><button type="button" data-seek="${at}"><span>${clock(at)}</span>${name}</button></li>`).join('')}</ol>
  </div>`
}

export function voiceSteps(lang) {
  return `<ol class="steps voice-steps">${chatgptSetup[lang].voiceSteps.map(step => `<li>${step}</li>`).join('')}</ol>`
}

const geminiRequirement = {
  en: 'Gemini custom apps are US only, for ages 18+ with a personal Google account.',
  zh: '仅限美国、18 岁以上、个人谷歌账号。',
}
export function appRequirement(lang, id) {
  if (id === 'chatgpt') return chatgptSetup[lang].requirement
  if (id === 'gemini') return geminiRequirement[lang]
  return ''
}

// Claude: upload the plugin first; the prefilled connector link (Open Claude) is the fallback.
export function claudeSteps(lang) {
  if (lang === 'en') return [
    '<a href="/download/plugin">Download ForeverLink-plugin.zip</a>, then open <strong>Customize → Plugins → Add → Upload plugin</strong> and choose it.',
    'Open ForeverLink and click <strong>Connect</strong> under Connectors. ForeverLink opens in your browser.',
  ]
  return [
    '<a href="/download/plugin">下载 ForeverLink-plugin.zip</a>，再打开 <strong>Customize → Plugins → Add → Upload plugin</strong> 选择它。',
    '打开 ForeverLink，在 Connectors 下点<strong>「Connect」</strong>，打开 ForeverLink 授权页。',
  ]
}

export function claudeFallback(lang, mcpUrl) {
  return lang === 'en'
    ? `No upload option? Click <strong>Open Claude</strong>, check that the server URL is <code>${mcpUrl}</code>, then choose <strong>Continue</strong> → <strong>Connect</strong>.`
    : `没有上传选项？点<strong>「打开 Claude」</strong>，核对服务器地址是 <code>${mcpUrl}</code>，再依次点<strong>「Continue → Connect」</strong>。`
}

const remoteNetworkNote = '需要能访问 Gemini / Grok 的网络。'
export const remoteAssistantSteps = {
  en: {
    gemini: [
      'At gemini.google.com, open <strong>Settings → Connected Apps → Custom apps → Add a custom app</strong>.',
      'Copy and paste the server URL. Enter a name if prompted. Click Connect. The ForeverLink page opens.',
    ],
    grok: [
      'On a paid Grok plan, go to grok.com/connectors and choose <strong>New Connector → Custom</strong>.',
      'Paste the server URL and start the connection.',
    ],
    perplexity: [
      'On Perplexity Pro or higher, open <strong>Settings → Connectors → + Custom connector → Remote</strong>.',
      'Copy and paste the server URL, then sign in.',
    ],
    lechat: [
      'In Le Chat by Mistral, open <strong>Connectors → + Add Connector → Custom MCP Connector</strong>.',
      'Copy and paste the server URL, leave the client secret empty, then sign in.',
    ],
  },
  zh: {
    gemini: [
      '在 gemini.google.com 打开 <strong>Settings → Connected Apps → Custom apps → Add a custom app</strong>，粘贴服务器地址。如需填写名称，请为连接器命名。发起连接后会打开 ForeverLink 授权页。',
      remoteNetworkNote,
    ],
    grok: [
      '使用 Grok 付费套餐，在 grok.com/connectors 打开 <strong>New Connector → Custom</strong>，粘贴服务器地址，发起连接后会打开 ForeverLink 授权页。',
      remoteNetworkNote,
    ],
    perplexity: [
      '使用 Perplexity Pro 或更高套餐，打开 <strong>Settings → Connectors → + Custom connector → Remote</strong>。',
      '粘贴服务器地址，然后登录。',
    ],
    lechat: [
      '在 Le Chat by Mistral 打开 <strong>Connectors → + Add Connector → Custom MCP Connector</strong>。',
      '粘贴服务器地址，客户端密钥留空，然后登录。',
    ],
  },
}

export const otherAssistants = {
  en: 'Any other assistant that supports remote MCP with OAuth: add the server URL and sign in.',
  zh: '其他支持远程 MCP（OAuth 登录）的助手：添加服务器地址并登录即可。',
}

// The five main uses: icon, name, and the question to copy. The AI's own menu and the addon use the same words.
export const uses = {
  en: [
    ['inv_misc_coin_02', 'Sell', 'Look at my professions, my stock and both auction houses. What should I sell today, how many, and at what price?'],
    ['inv_misc_coin_17', 'Flip', 'What is worth flipping now? Check the trend, supply and official changes, then tell me how many to buy and when to stop.'],
    ['ability_marksmanship', 'My fight', 'Review my last boss fight. Compared with my earlier pulls and best practice for my class and role, what should I change in my play and keybinds?'],
    ['inv_chest_plate04', 'Improve', 'What should I improve next? Compare BiS gear from every source, enchants, food and potions, with the gold cost of each.'],
    ['inv_misc_bone_humanskull_01', 'Wipe review', 'I lead the raid. Review that wipe: how did the first player die, and which three things do we change next pull?'],
  ],
  zh: [
    ['inv_misc_coin_02', '卖东西', '看看我的专业、库存和两个拍卖行，今天卖什么、卖多少、挂多少钱？'],
    ['inv_misc_coin_17', '倒卖', '现在有什么值得倒卖？看走势、存量和蓝贴，告诉我买多少、跌到多少钱该停手。'],
    ['ability_marksmanship', '复盘自己', '复盘我上一场 BOSS 战：和我之前几次、和本职业的最佳打法比，手法和键位该怎么改？'],
    ['inv_chest_plate04', '提升角色', '我先补什么？各来源的 BIS 装备、附魔、食物药剂一起比，每项花多少金？'],
    ['inv_misc_bone_humanskull_01', '死因复盘', '我上一场 BOSS 战是怎么死的：被什么打中，下一把先改哪三件事？'],
  ],
}

// The copy button's hit area covers its whole card, so one tap anywhere copies the question.
export function usesList(lang, tile, tag = 'h3', cards = uses[lang]) {
  const {copy, copied} = copyLabels[lang]
  return `<ul class="uses">${cards.map(([icon, name, question]) => `<li class="card use">${tile(icon)}<${tag}>${name}</${tag}>
    <div class="copy-value copy-use"><p>${question}</p><button type="button" class="copy-button" aria-label="${copy} ${name}" data-copied="${copied}" hidden><span aria-live="polite">${copy}</span></button></div></li>`).join('')}</ul>`
}

// One block = one idea: a heading with its key phrase in gold, at most one short line, and one visual.
export function block({tag = 'h3', title, line = '', aside = '', visual, cls = ''}) {
  return `<div class="block${cls ? ' ' + cls : ''}">
  <div class="block-text"><${tag} class="block-title">${title}</${tag}>${line ? `<p class="block-line">${line}</p>` : ''}${aside}</div>
  <div class="block-visual">${visual}</div>
</div>`
}

export const disclosure = (summary, lines, attributes = '') =>
  `<details class="more-line"${attributes}><summary>${summary}</summary>${lines.map(line => `<p>${line}</p>`).join('')}</details>`

// Labels match the cloud consent page and the local helper page.
const flowCopy = {
  en: {
    picker: 'Choose your app',
    instructions: 'How to add it',
    consentAlt: 'Allow read access after entering a pairing code',
    add: name => `${name}: <em>add ForeverLink</em>`,
    helper: (windows, mac) => `Need the desktop app? <a href="${windows}">Windows</a> · <a href="${mac}">Mac</a>`,
    approve: 'Allow <em>read access</em>',
    approveLine: 'Two pages open, one after the other. The second one is on your own computer: check that it shows your character. You then return to your AI app automatically.',
    consent: 'First page',
    approveButton: 'Approve on this computer',
    helperTitle: 'Second page',
    character: 'Level 60 Hunter',
    allow: 'Allow and connect',
    stuck: 'Approval didn’t work?',
    pairing: ['Go back to the ForeverLink consent page. On the computer where you play, open <strong>ForeverLink</strong> (formerly <strong>ForeverLink Pairing</strong>) from the desktop and get a pairing code.',
      'Paste it on the consent page, click <strong>Continue</strong>, then <strong>Allow read access</strong>.'],
    ask: 'Ask about <em>your character</em>',
    askLine: 'Start a new chat. In ChatGPT, type <code>@</code> and pick ForeverLink.',
    works: 'It works when the answer uses your own gear, gold or quests. ForeverLink isn’t in the list? Go back to <a href="#guide-assistant">Connect</a>.',
    pick: 'Start with one of <a href="#uses">these five questions</a>.',
  },
  zh: {
    picker: '选择你用的 AI 应用',
    instructions: '查看添加步骤',
    consentAlt: '输入配对码后，核对角色并允许读取',
    add: name => `${name}：<em>添加 ForeverLink</em>`,
    helper: (windows, mac) => `安装 ForeverLink 客户端：<a href="${windows}">Windows</a> · <a href="${mac}">Mac</a>`,
    approve: '允许读取<em>角色数据</em>',
    approveLine: '会先后打开两个页面。第二个就在你自己的电脑上，看看是不是你的角色再允许。之后会自动回到 AI 应用。',
    consent: '第一个页面',
    approveButton: '在这台电脑上批准',
    helperTitle: '第二个页面',
    character: '60 级猎人',
    allow: '允许并连接',
    stuck: '批准没成功？',
    pairing: ['回到 ForeverLink 授权页。在玩游戏的电脑上打开桌面上的 <strong>ForeverLink</strong>（旧版叫 <strong>ForeverLink Pairing</strong>），获取配对码。',
      '把配对码填到授权页，点<strong>「继续」</strong>，再点<strong>「允许读取」</strong>。'],
    ask: '试着问问<em>你的角色</em>',
    askLine: '新开对话。用 ChatGPT 时，输入 <code>@</code> 选择 ForeverLink。豆包选「工作」模式。',
    works: '回答里用到你自己的装备、金币或任务，就是成功了。列表里没有 ForeverLink？回到<a href="#guide-assistant">「连接」</a>这一步。',
    pick: '先从<a href="#uses">这五个问题</a>里挑一个。',
  },
}

function approvalScreens(c) {
  const character = `<span class="char"><b>Demohunter</b> · ${c.character}</span>`
  return `<ol class="screens">
    <li class="screen"><strong>${c.consent}</strong><span class="action-name">${c.approveButton}</span></li>
    <li class="screen local"><strong>${c.helperTitle}</strong>${character}<span class="action-name">${c.allow}</span></li>
  </ol>`
}

export function approvalBlock(lang, tag = 'h3') {
  const c = flowCopy[lang]
  const fallback = disclosure(c.stuck, [...c.pairing, guideShot('consent', lang, c.consentAlt)])
  return block({tag, title: c.approve, line: c.approveLine, aside: fallback, visual: approvalScreens(c), cls: 'approval'})
}

// Pictures stay in browser caches for 30 days: raise the version when one is redrawn.
const PICTURE_VERSIONS = {chatgpt: 4, download: 2}
export const pictureSrc = (id, lang) => `/guide/${id}-${lang}.webp${PICTURE_VERSIONS[id] ? `?v=${PICTURE_VERSIONS[id]}` : ''}`

const guideShot = (id, lang, alt) => {
  const src = pictureSrc(id, lang)
  return `<a class="enlarge" href="${src}"><img src="${src}" width="1024" height="512" loading="lazy" alt="${alt}"></a>`
}

// The last step. The guide lists the questions right here; the home page has them near its top.
export function askBlock(lang, {tag = 'h3', list = ''} = {}) {
  const c = flowCopy[lang]
  return `<div class="ask"><div class="block-text"><${tag} class="block-title">${c.ask}</${tag}><p class="block-line">${c.askLine}<br>${list ? c.works : c.pick}</p></div>${list}</div>`
}

function chatShortcuts(lang) {
  const zh = lang === 'zh'
  const paste = zh ? '粘贴到 ChatGPT 自定义指令、Claude 项目指令或豆包智能体的提示词中。'
    : 'Paste into ChatGPT Custom Instructions, Claude Project instructions, or a Doubao agent.'
  const instructions = [
    zh ? '当我只发以下关键词时，请用 ForeverLink 查询。' : 'When I send just one of these shortcuts, use ForeverLink.',
    '角色 / me → character_card {"view":"overview"}',
    '团本 / raid → character_card {"view":"raid"}',
    '今天做什么 / today → journal {"view":"next"}',
    '复盘 / 灭团 / review → combat {"view":"encounters","limit":5}',
    'wipe → combat {"view":"group"}',
    '提升 / improve → equipment {"view":"upgrades"} → readiness {"view":"raid"} → economy {"view":"history"} ' + (zh ? '查每件的价格' : 'for each item’s price'),
    '倒卖 / flip → economy {"view":"flips"} → economy {"view":"history"} → journal {"view":"news"}',
    '卖什么 / sell → economy {"view":"craft"} ' + (zh
      ? '（不加筛选）→ journal {"view":"news"} 查看暴雪改动 → 能联网时再搜索《魔兽世界：无限》社区讨论。'
      : '(no filters) → journal {"view":"news"} for Blizzard changes → search WoW Forever community posts if available.'),
    zh ? '搜索时不带玩家数据。分列近 7 天稳定畅销的物品、机会和风险。数字注明来源和时间，缺数据时说明。'
      : 'Keep player data out of searches. List stable picks over 7 days, opportunities and risks. Cite dated sources or flag gaps.',
    zh ? '每次用 ForeverLink 回答后，列出 2–3 个带编号的下一步。我只发一个数字时，按上次列表选择对应项。'
      : 'End each ForeverLink answer with 2–3 numbered next steps. A lone digit selects from the last list.',
  ].join('\n')
  return `<details class="more-line" id="shortcuts"><summary>${zh ? '设置快捷提问' : 'Set up chat shortcuts'}</summary>
    <p>${paste}</p>${copyValue(lang, 'shortcuts', instructions, 'pre')}</details>`
}

// Assistants whose setup asks you to paste the server URL get it next to their steps.
const needsUrl = new Set(['gemini', 'grok', 'perplexity', 'lechat', 'doubao', 'qwen'])

export function connectFlow(t, {ids, logos, appHref, mcpUrl, tag = 'h3', guide = false}) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const c = flowCopy[lang]
  const prefix = lang === 'en' ? '' : '/zh'
  const line = guide ? '' : c.helper(prefix + '/download/windows/start', prefix + '/download/mac/start')
  const panel = id => {
    const name = t.appNames[id]
    const requirement = appRequirement(lang, id)
    const steps = `<ol class="steps">${t.apps[id].map(step => `<li>${step}</li>`).join('')}</ol>${t.fallback[id] ? `<p class="fallback">${t.fallback[id]}</p>` : ''}`
    const card = `<div class="card add-card">
      ${requirement ? `<p class="fallback">${requirement}</p>` : ''}
      ${needsUrl.has(id) ? copyUrl(lang, t.urlLabel, mcpUrl) : ''}
      ${guide ? steps : `<details class="more-line instructions"><summary>${c.instructions}</summary>${steps}</details>`}
      <a class="btn ghost" href="${appHref(id)}" rel="noopener">${logos[id]}${t.open(name)} ↗</a>
    </div>`
    const alt = guideCopy[lang].pictures[id]
    const picture = alt ? `<div class="shot">${guideShot(id, lang, alt)}</div>` : null
    const voice = guide && id === 'chatgpt'
      ? `<details class="more-line"><summary>${chatgptSetup[lang].voiceTitle}</summary>${voiceSteps(lang)}</details>` : ''
    return `<div class="panel p-${id}">${block({tag, title: c.add(name), line, aside: picture ? card : '', visual: (picture ?? card) + voice, cls: picture ? 'pictured' : ''})}</div>`
  }
  return `<div class="tabs connect-flow" role="group" aria-label="${c.picker}">
    ${ids.map((id, i) => `<input class="sr" type="radio" name="app" id="app-${id}"${i ? '' : ' checked'}>`).join('')}
    <div class="tablist picker">${ids.map(id => `<label for="app-${id}">${logos[id]}${t.appNames[id]}</label>`).join('')}</div>
    <div class="panels">${ids.map(panel).join('\n')}</div>
  </div>
  ${approvalBlock(lang, tag)}`
}

// The addon on its own, from download to asking out loud. In-game steps are drawn, not screenshots.
const addonCopy = {
  en: {
    link: 'Get the addon',
    title: 'Only want <em>the addon?</em>',
    line: 'If you installed the desktop app, you already have it and can skip this part. Works with WoW Forever only, for now.',
    get: 'Download <em>the addon</em>',
    getLine: 'Easiest: the ForeverLink desktop app installs the addon too.',
    sites: 'Or get it from an addon site. Choose the <strong>Forever</strong> game version.',
    manual: 'Install by hand',
    manualLines: releases => [
      `Download <strong>ForeverLink-v…-forever.zip</strong> from <a href="${releases}">GitHub Releases</a>. Unzip it into the AddOns folder, so the <code>ForeverLink</code> folder holds <code>ForeverLink.toc</code>.`,
      'Windows: <code>C:\\Program Files (x86)\\World of Warcraft\\_forever_\\Interface\\AddOns\\ForeverLink\\</code>',
      'Mac: <code>/Applications/World of Warcraft/_forever_/Interface/AddOns/ForeverLink/</code>',
    ],
    enable: 'Turn it on <em>in game</em>',
    enableLine: 'On the character screen, click <strong>AddOns</strong> and tick <strong>ForeverLink</strong>. Log in and type <code>/reload</code>.',
    enableNote: 'Type <code>/flk</code> to see the addon version. Settings: Esc → Options → AddOns → ForeverLink, or <code>/flk settings</code>. The in-game picture guide opens at login until you finish it.',
    art: 'AddOns',
    client: 'Install the <em>ForeverLink desktop app</em>',
    clientLine: 'Addons can’t go online, so the desktop app passes your data to your AI. Installed the addon with the app? Skip this.',
    clientAction: 'Install steps',
    connect: 'Add ForeverLink <em>in ChatGPT</em>',
    connectLine: 'Then approve the connection on the computer you play on. Other AI apps work too.',
    connectAction: 'How to add it',
    voice: 'Turn on Voice <em>and ask</em>',
    voiceLine: 'Start a new chat, type <code>@</code> and pick ForeverLink, then tap the Voice button next to the message box.',
    voiceAction: 'Watch the demo',
  },
  zh: {
    link: '下载插件',
    title: '只想装<em>插件？</em>',
    line: '装过客户端的话，插件已经一起装好了，这部分可以跳过。目前只支持《魔兽世界：无限》。',
    get: '下载<em>插件</em>',
    getLine: '推荐用 ForeverLink 客户端安装，插件会一起装好。',
    sites: '也可以从插件网站下载，游戏版本选 <strong>Forever</strong>。',
    manual: '手动安装',
    manualLines: releases => [
      `从 <a href="${releases}">GitHub Releases</a> 下载 <strong>ForeverLink-v…-forever.zip</strong>，解压到 AddOns 文件夹，确保 <code>ForeverLink</code> 文件夹里有 <code>ForeverLink.toc</code>。`,
      'Windows：<code>C:\\Program Files (x86)\\World of Warcraft\\_forever_\\Interface\\AddOns\\ForeverLink\\</code>',
      'Mac：<code>/Applications/World of Warcraft/_forever_/Interface/AddOns/ForeverLink/</code>',
    ],
    enable: '在游戏里<em>启用插件</em>',
    enableLine: '在角色选择界面点「插件」，勾选 <strong>ForeverLink</strong>。进入游戏后输入 <code>/reload</code>。',
    enableNote: '输入 <code>/flk</code> 会显示插件版本。设置在 Esc →「选项」→「插件」→ ForeverLink，或输入 <code>/flk settings</code>。登录时会打开游戏内图文教程，看完就不再弹出。',
    art: '插件',
    client: '安装 <em>ForeverLink 客户端</em>',
    clientLine: '插件不能联网，要靠客户端把数据交给 AI。用客户端装的插件，可以跳过这步。',
    clientAction: '安装步骤',
    connect: '在 ChatGPT 里<em>添加 ForeverLink</em>',
    connectLine: '添加后，在玩游戏的电脑上批准连接。也可以用其他 AI 应用。',
    connectAction: '查看添加步骤',
    voice: '打开语音，<em>边玩边问</em>',
    voiceLine: '新开对话，输入 <code>@</code> 选 ForeverLink，再点输入框旁的语音按钮。',
    voiceAction: '看演示视频',
  },
}
// A drawn AddOns list: synthetic rows, no real addon names.
const addonArt = a => `<div class="addon-art" aria-hidden="true">
    <div class="addon-window"><strong>${a.art}</strong>
      <span class="addon-row on"><i></i>ForeverLink</span>
      <span class="addon-row"><i></i><b></b></span>
      <span class="addon-row"><i></i><b class="short"></b></span>
    </div>
    <span class="addon-chat">/reload</span>
  </div>`

const arrowLink = (href, label) => `<a class="host-link" href="${href}">${label} <span aria-hidden="true">→</span></a>`

export function setupScene(id, lang, macGlyph, app) {
  const label = lang === 'zh' ? (app ? '下载 Mac 版' : '在 Mac 上安装') : (app ? 'Download for Mac' : 'Install on Mac')
  const mac = id === 'download' ? `<span class="mac-download" aria-hidden="true"><span class="btn gold">${macGlyph}${label}</span>${app ? 'ForeverLink-macos.dmg' : ''}</span>` : ''
  return `<span class="scene scene-${id}"><img src="${pictureSrc(id, lang)}" width="1024" height="512" alt="" loading="lazy">${mac}</span>`
}

export function addonFlow(lang, {home, downloads, glyphs, sites, releases, labels, app}) {
  const a = addonCopy[lang]
  const get = `<div class="addon-get"><a class="btn gold" href="${downloads.windows}">${glyphs.windows}<span>${labels.windows}</span></a><a class="btn ghost" href="${downloads.mac}">${glyphs.mac}<span>${labels.mac}</span></a></div>`
  const siteCard = `<div class="card addon-card">
    <p>${a.sites}</p>
    <ul class="addon-sites">${sites.map(({id, name, href}) => `<li><a href="${href}" rel="noopener"><img src="/guide/addon-${id}.webp" width="36" height="36" alt="" loading="lazy"><span>${name}<i aria-hidden="true"> ↗</i></span></a></li>`).join('')}</ul>
    ${disclosure(a.manual, a.manualLines(releases))}
  </div>`
  const scene = (id, href) => `<a class="addon-scene" href="${href}" tabindex="-1" aria-hidden="true">${setupScene(id, lang, glyphs.mac, app)}</a>`
  const voice = player(lang, {cls: 'addon-voice'})
  return `<section class="guide-step addon-flow" id="addon">
    <div class="addon-head"><h2>${a.title}</h2><p>${a.line}</p></div>
    ${block({title: a.get, line: a.getLine, aside: get, visual: siteCard})}
    ${block({title: a.enable, line: a.enableLine, aside: `<p class="block-note">${a.enableNote}</p>`, visual: addonArt(a)})}
    ${block({title: a.client, line: a.clientLine, aside: arrowLink('#install', a.clientAction), visual: scene('download', '#install')})}
    ${block({title: a.connect, line: a.connectLine, aside: arrowLink('#app-chatgpt', a.connectAction), visual: scene('chatgpt', '#app-chatgpt')})}
    ${block({title: a.voice, line: a.voiceLine, aside: arrowLink(home, a.voiceAction), visual: voice, cls: 'addon-last'})}
  </section>`
}

export const guideCopy = {
  en: {
    title: 'ForeverLink setup guide: connect ChatGPT or Claude to WoW Forever',
    heading: 'ForeverLink <em>setup guide</em>',
    description: 'Install the ForeverLink desktop app, add ForeverLink to ChatGPT or Claude, and approve on the computer where you play. Your AI gets read-only access to your WoW Forever character.',
    armory: 'No install? Try the Armory',
    hosting: 'Self-host or run locally',
    links: ['Install', 'Log in', 'Connect', 'Ask'],
    os: 'Operating system',
    install: 'Install the <em>ForeverLink desktop app</em>',
    why: 'WoW addons can’t go online. The ForeverLink desktop app passes your character’s data to ChatGPT, so its answers fit your gear, bags and quests.',
    phone: 'On your phone? Open <strong>wowforeverlink.com/guide</strong> on the computer you play on.',
    windows: 'Open <strong>ForeverLinkSetup.exe</strong> from your downloads. If Windows shows a blue warning, click <strong>More info</strong> → <strong>Run anyway</strong>.',
    setup: ['Click <strong>Agree and install</strong>.', 'When you see <strong>ForeverLink is ready</strong>, click <strong>Open ForeverLink</strong> and leave it open.'],
    login: 'Log in and <em>save your character</em>',
    loginSteps: ['If WoW was open during setup, quit it completely and reopen it.', 'Log in to the character you want to ask about.', 'The ForeverLink guide opens in the game. Click <strong>App installed: save character</strong>. The screen loads once more.'],
    loginNote: 'No guide? Press <strong>Enter</strong> to open the chat box, type <code>/reload</code> and press <strong>Enter</strong> again.',
    loginDone: 'The ForeverLink app now says <strong>Connect your AI and start asking</strong>.',
    save: 'App installed: save character',
    others: 'Other ways',
    windowsButton: 'Download ForeverLinkSetup.exe',
    windowsArt: 'Windows SmartScreen highlights More info and Run anyway',
    script: 'Press <strong>⌘ Space</strong> to find Terminal. Open it, paste this command and press <strong>Return</strong>.',
    mac: 'Open <strong>ForeverLink-macos.dmg</strong>, drag ForeverLink to <strong>Applications</strong>, then open it from there.',
    stuck: 'Stuck?',
    trouble: ['Character missing? Log in to the character you want to connect. Press <strong>Enter</strong>, type <code>/reload</code> and press <strong>Enter</strong> again.',
      'No character data? Turn on the ForeverLink connector in the chat, or type <code>/flk guide</code> in WoW.'],
    pictures: {chatgpt: 'The ForeverLink page in ChatGPT Plugins, with Connect highlighted'},
  },
  zh: {
    title: 'ForeverLink 新手教程：把 ChatGPT、豆包接入《魔兽世界：无限》',
    heading: 'ForeverLink <em>新手教程</em>',
    description: '先安装 ForeverLink 客户端，再把 ForeverLink 加到 ChatGPT、豆包等 AI 应用，最后在玩游戏的电脑上批准。AI 只能读取你的《魔兽世界：无限》角色数据。',
    armory: '暂时不想装？先用英雄榜',
    hosting: '自部署或纯本地',
    links: ['安装', '登录游戏', '连接', '提问'],
    os: '操作系统',
    install: '安装 <em>ForeverLink 客户端</em>',
    why: '魔兽插件自己不能上网。ForeverLink 客户端负责把你的角色数据传给 ChatGPT，它才能按你的装备、背包和任务来回答。',
    phone: '正在用手机看？请在玩游戏的电脑上打开 <strong>wowforeverlink.com/zh/guide</strong>。',
    windows: '在下载文件夹里打开 <strong>ForeverLinkSetup.exe</strong>。如果出现蓝色提示，点<strong>「更多信息」</strong>→<strong>「仍要运行」</strong>。',
    setup: ['点<strong>「同意并安装」</strong>。', '看到<strong>「装好了」</strong>，点<strong>「打开 ForeverLink」</strong>，先别关。'],
    login: '登录游戏，<em>保存角色</em>',
    loginSteps: ['如果安装时游戏开着，先完全退出再重开。', '登录你想问的那个角色。', '游戏里会弹出 ForeverLink 教程，点<strong>「客户端已装好，保存角色」</strong>，画面会重新加载一次。'],
    loginNote: '没弹出教程？按<strong>回车</strong>打开聊天框，输入 <code>/reload</code>，再按<strong>回车</strong>。',
    loginDone: 'ForeverLink 客户端会显示<strong>「连上 AI，就可以开始问了」</strong>。',
    save: '客户端已装好，保存角色',
    others: '其他方式',
    windowsButton: '下载 ForeverLinkSetup.exe',
    windowsArt: 'Windows 安全提示中的「更多信息」和「仍要运行」按钮',
    script: '按 <strong>⌘ 空格</strong> 搜索并打开「终端」，粘贴命令后按<strong>回车</strong>。',
    mac: '打开 <strong>ForeverLink-macos.dmg</strong>，把 ForeverLink 拖进<strong>「应用程序」</strong>，再从那里打开。',
    stuck: '卡住了？',
    trouble: ['没找到角色？登录要连接的角色，按<strong>回车</strong>，输入 <code>/reload</code>，再按<strong>回车</strong>。',
      '回答里没有角色数据？在对话里启用 ForeverLink，或在游戏里输入 <code>/flk guide</code>。'],
    pictures: {
      chatgpt: 'ChatGPT 插件目录里的 ForeverLink 页面，标出 Connect（连接）按钮',
      doubao: '豆包电脑版的自定义连接器表单和「去授权」按钮',
      kimi: 'Kimi 工作依次展示创建插件、发送提示词和安装 ForeverLink',
    },
  },
}

// The button a new player clicks in the addon's own guide, in the game.
export const saveScene = lang => `<span class="addon-window save-window"><strong>ForeverLink</strong><span class="game-button">${guideCopy[lang].save}</span></span>`

export function guideBody(t, {ids, mcpUrl, appHref, logos, feedback, os = 'windows', addon, tile}) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const g = guideCopy[lang]
  const zh = lang === 'zh'
  const list = steps => `<ol class="steps">${steps.map(step => `<li>${step}</li>`).join('')}</ol>`
  return `<main class="wrap guide">
  <div class="guide-intro"><h1>${g.heading}</h1>
    <p class="guide-why">${g.why}</p>
    <nav class="guide-map">${['install', 'guide-login', 'guide-assistant', 'guide-ask'].map((id, i) => `<a href="#${id}">${g.links[i]}</a>`).join('')}</nav></div>
  <p class="phone-note">${g.phone}</p>
  <section class="guide-step tabs" id="install" role="group" aria-label="${g.os}">
    ${['windows', 'mac'].map(id => `<input class="sr" type="radio" name="os" id="os-${id}"${id === os ? ' checked' : ''}>`).join('')}
    <div class="tablist os"><label for="os-windows">Windows</label><label for="os-mac">Mac</label></div>
    <div class="panels">
      <div class="panel p-windows">${block({tag: 'h2', title: g.install, aside: `<a class="btn gold" href="/download/windows">${g.windowsButton}</a>${list([g.windows, ...g.setup])}`, visual: `<div class="smartscreen-art"><img src="/guide/install-${lang}.webp" width="1024" height="512" alt="${g.windowsArt}"></div>`})}</div>
      <div class="panel p-mac">${block({tag: 'h2', title: g.install, aside: addon.app ? `<a class="btn gold" href="${addon.downloads.mac}">${addon.labels.mac}</a>${list([g.mac, ...g.setup])}` : list([g.script, ...g.setup]) + copyValue(lang, 'mac', macCommand, 'guide-code'), visual: `<a class="release-line" href="${lang === 'en' ? '/data' : '/zh/data'}#updates">${addon.versions} · ${lang === 'en' ? 'How to update' : '如何更新'} →</a>`})}</div>
    </div>
  </section>
  <section class="guide-step" id="guide-login">
    ${block({tag: 'h2', title: g.login, aside: `${list(g.loginSteps)}<p class="block-note">${g.loginNote}</p><p class="step-done">${g.loginDone}</p>`, visual: `<div class="addon-art" aria-hidden="true">${saveScene(lang)}</div>`})}
  </section>
  <section class="guide-step" id="guide-assistant">
    ${connectFlow(t, {ids, logos, appHref, mcpUrl, tag: 'h2', guide: true})}
  </section>
  <section class="guide-step" id="guide-ask">
    ${askBlock(lang, {tag: 'h2', list: usesList(lang, tile)})}
    ${chatShortcuts(lang)}
  </section>
  <section class="guide-film" id="film">${filmBlock(lang)}</section>
  <section class="guide-step" id="guide-others">
    <h2 class="block-title">${g.others}</h2>
    <p class="quiet-links"><a href="${lang === 'en' ? '/data' : '/zh/data'}">${lang === 'en' ? 'What ForeverLink reads' : 'ForeverLink 会读取什么'}</a><a href="#addon">${addonCopy[lang].link}</a><a href="${t.path}?source=armory#start">${g.armory}</a><a href="${t.path}#hosting">${g.hosting}</a></p>
    ${disclosure(zh ? '用的是其他应用？' : 'Using a different app?', [otherAssistants[lang]])}
  </section>
  ${addonFlow(lang, {home: t.path, ...addon})}
  <section class="guide-step" id="guide-trouble">
    ${disclosure(g.stuck, g.trouble)}
    <p class="note">${feedback}</p>
  </section>
</main>`
}
