// Web setup follows the cloud consent and local helper labels.
export const macCommand = 'curl -fsSL https://wowforeverlink.com/mac | bash'

const copyLabels = {
  en: {copy: 'Copy', copied: 'Copied', url: 'server URL', mac: 'Mac install command', deploy: 'Cloudflare deploy commands', upload: 'companion upload commands', source: 'local setup commands', stdio: 'local MCP configuration'},
  zh: {copy: '复制', copied: '已复制', url: '服务器地址', mac: 'Mac 安装命令', name: '连接器名称', kimi: 'Kimi 插件提示词', json: 'WorkBuddy JSON 配置', deploy: 'Cloudflare 部署命令', upload: 'ForeverLink 客户端上传命令', source: '本地安装命令', stdio: '本地 MCP 配置'},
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

export const chatgptSetup = {
  en: {
    requirement: 'Needs a paid ChatGPT plan. On the free plan, use Claude instead.',
    steps: [
      'In ChatGPT on the web, open <strong>Plugins</strong> → <strong>Add</strong> → <strong>Add custom MCP server</strong>.',
      'Enter a name, paste the server URL, choose <strong>OAuth</strong>, then select <strong>Create</strong>.',
      'Select <strong>Install</strong> if prompted, then <strong>Connect</strong>.',
    ],
    desktop: 'Using the ChatGPT desktop app? You can upload <a href="/download/plugin">ForeverLink-plugin.zip</a> instead.',
    voiceTitle: 'Use ChatGPT Voice',
    voiceSteps: [
      '<a href="#app-chatgpt">Connect ForeverLink in ChatGPT</a>.',
      'In a new chat, type <code>@</code> and choose <strong>ForeverLink</strong> or the name you gave it.',
      'Tap the <strong>Voice</strong> button next to the message box.',
      'Ask as you play, “How far am I from Honored with Barkskin Burrow?”',
    ],
  },
  zh: {
    requirement: '需要 ChatGPT 付费账号。没有的话，可以用豆包或 Claude。',
    steps: [
      '在 ChatGPT 网页版打开 <strong>Plugins</strong> → <strong>Add</strong> → <strong>Add custom MCP server</strong>。',
      '填写名称，粘贴服务器地址，认证选 <strong>OAuth</strong>，再点 <strong>Create</strong>。',
      '如果出现 <strong>Install</strong> 就点击它，再点 <strong>Connect</strong>。',
    ],
    desktop: '使用 ChatGPT 桌面应用？也可以上传 <a href="/download/plugin">ForeverLink-plugin.zip</a>。',
    voiceTitle: '用 ChatGPT 语音提问',
    voiceSteps: [
      '<a href="#app-chatgpt">在 ChatGPT 里连接 ForeverLink</a>。',
      '新开一个对话，输入 <code>@</code>，选择 <strong>ForeverLink</strong> 或你给它起的名字。',
      '点输入框旁的<strong>语音按钮</strong>。',
      '边玩边问「我的命中够了吗？」',
    ],
  },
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

export const firstQuestion = {
  en: 'Which character can you see, when was it last updated, and which of my gear has no enchant?',
  zh: '你能看到我的哪个角色？什么时候更新的？哪几件装备没附魔？',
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
    picker: 'Choose your AI',
    add: name => `${name}: <em>add ForeverLink</em>`,
    helper: (windows, mac) => `Helper installed? Continue below. Not yet: <a href="${windows}">Windows</a> · <a href="${mac}">Mac</a>`,
    approve: 'Approve <em>on your computer</em>',
    approveLine: 'On the computer where you play.',
    consent: 'Connect ForeverLink to ChatGPT',
    approveButton: 'Approve on this computer',
    helperTitle: 'ChatGPT wants to connect',
    character: 'Level 60 Hunter',
    allow: 'Allow and connect',
    stuck: 'Approval didn’t work?',
    pairing: ['Go back to the ForeverLink consent page. On the computer where you play, open <strong>ForeverLink Pairing</strong> from the desktop and get a pairing code.',
      'Paste it on the consent page, click <strong>Continue</strong>, then <strong>Allow read access</strong>.'],
    ask: 'Just <em>ask</em>',
    askLine: 'Start a new chat and ask about your character. In ChatGPT, type <code>@</code> and pick ForeverLink (or the name you chose).',
    askAlt: 'A chat answer about Demohunter’s gear, marked ForeverLink · read-only',
  },
  zh: {
    picker: '选择你的 AI',
    add: name => `${name}：<em>添加 ForeverLink</em>`,
    helper: (windows, mac) => `已装好 ForeverLink 客户端？直接往下。还没装：<a href="${windows}">Windows</a> · <a href="${mac}">Mac</a>`,
    approve: '在电脑上<em>批准</em>',
    approveLine: '在玩游戏的电脑上操作。',
    consent: '将 ForeverLink 连接到 ChatGPT',
    approveButton: '在这台电脑上批准',
    helperTitle: 'ChatGPT 想连接',
    character: '60 级猎人',
    allow: '允许并连接',
    stuck: '批准没成功？',
    pairing: ['回到 ForeverLink 授权页。在玩游戏的电脑上打开桌面上的 <strong>ForeverLink Pairing</strong>，获取配对码。',
      '把配对码填到授权页，点<strong>「继续」</strong>，再点<strong>「允许读取」</strong>。'],
    ask: '好了，<em>直接问</em>',
    askLine: '新开一个对话，问问你的角色。在 ChatGPT 中，输入 <code>@</code> 并选择 ForeverLink（或你填写的名称）。',
    askAlt: '示例对话：回答上方显示 ForeverLink · 只读，内容是 Demohunter 的装备',
  },
}

function approvalScreens(c) {
  const character = `<span class="char"><b>Demohunter</b> · ${c.character}</span>`
  return `<ol class="screens">
    <li class="screen"><span class="addr">mcp.wowforeverlink.com</span><strong>${c.consent}</strong><span class="fake-btn">${c.approveButton}</span></li>
    <li class="screen local"><span class="addr">127.0.0.1:47615</span><strong>${c.helperTitle}</strong>${character}<span class="fake-btn">${c.allow}</span></li>
  </ol>`
}

export function approvalBlock(lang, tag = 'h3') {
  const c = flowCopy[lang]
  return block({tag, title: c.approve, line: c.approveLine, aside: disclosure(c.stuck, c.pairing), visual: approvalScreens(c), cls: 'approval'})
}

// The sample chat, cropped to its card.
const askShot = (lang, alt) => `<div class="shot crop-ask"><img src="/guide/ask-${lang}.webp" width="1024" height="512" loading="lazy" alt="${alt}"></div>`

export function askBlock(lang, {tag = 'h3', line, chips = []} = {}) {
  const c = flowCopy[lang]
  const examples = chips.length ? `<ul class="chips">${chips.map(chip => `<li>${chip}</li>`).join('')}</ul>` : ''
  return block({tag, title: c.ask, line: line ?? c.askLine, aside: examples, visual: askShot(lang, c.askAlt), cls: 'ask'})
}

// Assistants whose setup asks you to paste the server URL get it next to their steps.
const needsUrl = new Set(['chatgpt', 'gemini', 'grok', 'perplexity', 'lechat', 'doubao', 'qwen'])

export function connectFlow(t, {ids, logos, appHref, mcpUrl, tag = 'h3', pictures = {}, guide = false}) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const c = flowCopy[lang]
  const prefix = lang === 'en' ? '' : '/zh'
  const line = guide ? '' : c.helper(prefix + '/download/windows/start', prefix + '/download/mac/start')
  const panel = id => {
    const name = t.appNames[id]
    const requirement = appRequirement(lang, id)
    const card = `<div class="card add-card">${requirement ? `<p class="fallback">${requirement}</p>` : ''}${needsUrl.has(id) ? copyUrl(lang, t.urlLabel, mcpUrl) : ''}<ol class="steps">${t.apps[id].map(step => `<li>${step}</li>`).join('')}</ol>${t.fallback[id] ? `<p class="fallback">${t.fallback[id]}</p>` : ''}<a class="btn ghost" href="${appHref(id)}" rel="noopener">${logos[id]}${t.open(name)} ↗</a></div>`
    const picture = pictures[id]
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

export const guideCopy = {
  en: {
    title: 'ForeverLink setup guide',
    heading: 'ForeverLink <em>setup guide</em>',
    description: 'Install the helper, add ForeverLink to your AI, and approve access on the computer where you play. Your assistant gets read-only access to your WoW Forever character.',
    armory: 'No install? Try the Armory',
    hosting: 'Self-host or run locally',
    os: 'Operating system',
    install: 'Install <em>the helper</em>',
    windows: 'Open <strong>ForeverLinkSetup.exe</strong>. If SmartScreen appears, click <strong>More info</strong> → <strong>Run anyway</strong>.',
    windowsButton: 'Download ForeverLinkSetup.exe',
    windowsArt: 'Windows SmartScreen highlights More info and Run anyway',
    mac: 'Open Terminal, paste this line and press <strong>Return</strong>.',
    macArt: 'Spotlight search shows how to open Terminal',
    restart: 'If WoW was open during setup, quit it completely and reopen it. Then log in to the character you want to connect and type <code>/reload</code>.',
    craft: 'Using my known recipes and materials, what should I craft and how many should I post based on today’s prices and recent sales?',
    stuck: 'Stuck?',
    trouble: ['Character missing? Log in to the character you want to connect and type <code>/reload</code>.',
      'No character data? Turn on the ForeverLink connector in the chat, or type <code>/flk guide</code> in WoW.'],
    pictures: {},
  },
  zh: {
    title: 'ForeverLink 新手教程',
    heading: 'ForeverLink <em>新手教程</em>',
    description: '先安装 ForeverLink 客户端，再把 ForeverLink 加到 AI，最后在玩游戏的电脑上批准。AI 只能读取你的《魔兽世界：无限》角色数据。',
    armory: '暂时不想装？先用英雄榜',
    hosting: '自部署或纯本地',
    os: '操作系统',
    install: '安装 <em>ForeverLink 客户端</em>',
    windows: '打开 <strong>ForeverLinkSetup.exe</strong>。如果弹出安全提示，点<strong>「更多信息」</strong>→<strong>「仍要运行」</strong>。',
    windowsButton: '下载 ForeverLinkSetup.exe',
    windowsArt: 'Windows 安全提示中的「更多信息」和「仍要运行」按钮',
    mac: '打开「终端」，粘贴这行命令并按<strong>回车</strong>。',
    macArt: '在 Spotlight 中搜索并打开「终端」',
    restart: '如果安装时游戏开着，请完全退出再重开。然后登录要连接的角色，输入 <code>/reload</code>。',
    askLine: '新开一个对话。豆包先选<strong>「工作」</strong>模式。ChatGPT 输入 <code>@</code>，再选 ForeverLink（或你填写的名称）。',
    craft: '结合我会的配方、手头的材料和拍卖行的价格与销量，今天该做什么、挂多少？',
    stuck: '卡住了？',
    trouble: ['没找到角色？登录要连接的角色，输入 <code>/reload</code>。',
      '回答里没有角色数据？在对话里启用 ForeverLink，或在游戏里输入 <code>/flk guide</code>。'],
    pictures: {
      doubao: '豆包电脑版的自定义连接器表单和「去授权」按钮',
      kimi: 'Kimi 工作依次展示创建插件、发送提示词和安装 ForeverLink',
    },
  },
}

export function guideBody(t, {ids, mcpUrl, appHref, logos, feedback, os = 'windows'}) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const g = guideCopy[lang]
  const shot = (id, alt, lazy = true) => `<div class="shot"><img src="/guide/${id}-${lang}.webp" width="1024" height="512"${lazy ? ' loading="lazy"' : ''} alt="${alt}"></div>`
  const pictures = Object.fromEntries(Object.entries(g.pictures).map(([id, alt]) => [id, shot(id, alt)]))
  const restart = `<p class="block-note">${g.restart}</p>`
  return `<main class="wrap guide">
  <div class="guide-intro"><h1>${g.heading}</h1>
    <p class="quiet-links"><a href="${t.path}?source=armory#start">${g.armory}</a><a href="${t.path}#hosting">${g.hosting}</a></p></div>
  <section class="guide-step tabs" id="install" role="group" aria-label="${g.os}">
    ${['windows', 'mac'].map(id => `<input class="sr" type="radio" name="os" id="os-${id}"${id === os ? ' checked' : ''}>`).join('')}
    <div class="tablist os"><label for="os-windows">Windows</label><label for="os-mac">Mac</label></div>
    <div class="panels">
      <div class="panel p-windows">${block({tag: 'h2', title: g.install, line: g.windows, aside: `<a class="btn gold" href="/download/windows">${g.windowsButton}</a>${restart}`, visual: `<div class="smartscreen-art"><img src="/guide/install-${lang}.webp" width="1024" height="512" alt="${g.windowsArt}"></div>`})}</div>
      <div class="panel p-mac">${block({tag: 'h2', title: g.install, line: g.mac, aside: copyValue(lang, 'mac', macCommand, 'guide-code') + restart, visual: shot('mac1', g.macArt)})}</div>
    </div>
  </section>
  <section class="guide-step" id="guide-assistant">
    ${connectFlow(t, {ids, logos, appHref, mcpUrl, tag: 'h2', pictures, guide: true})}
    <p class="note">${otherAssistants[lang]}</p>
  </section>
  <section class="guide-step" id="guide-ask">
    ${askBlock(lang, {tag: 'h2', line: g.askLine, chips: [firstQuestion[lang], g.craft]})}
  </section>
  <section class="guide-step" id="guide-trouble">
    ${disclosure(g.stuck, g.trouble)}
    <p class="note">${feedback}</p>
  </section>
</main>`
}
