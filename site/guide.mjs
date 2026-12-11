// Web setup follows the cloud consent and local helper labels.
export const macCommand = 'curl -fsSL https://wowforeverlink.com/mac | bash'

const copyLabels = {
  en: {copy: 'Copy', copied: 'Copied', url: 'server URL', mac: 'Mac install command', deploy: 'Cloudflare deploy commands', upload: 'companion upload commands', source: 'local setup commands', stdio: 'local MCP configuration'},
  zh: {copy: '复制', copied: '已复制', url: '服务器地址', mac: 'Mac 安装命令', name: '连接器名称', kimi: 'Kimi 插件提示词', json: 'WorkBuddy JSON 配置', deploy: 'Cloudflare 部署命令', upload: '助手上传命令', source: '本地安装命令', stdio: '本地 MCP 配置'},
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
    steps: [
      'On a paid ChatGPT plan, open <strong>Plugins</strong> → <strong>Add</strong> → <strong>Add custom MCP server</strong>.',
      'Name it <strong>ForeverLink</strong>, paste the server URL, choose <strong>OAuth</strong>, then select <strong>Create</strong>.',
      'Select <strong>Install</strong> if prompted, then <strong>Connect</strong>. After approval, use <code>@ForeverLink</code> in a new chat.',
    ],
    desktop: 'Using the ChatGPT desktop app? You can upload <a href="/download/plugin">ForeverLink-plugin.zip</a> instead.',
  },
  zh: {
    steps: [
      'ChatGPT 网页版需要付费套餐。打开 <strong>Plugins</strong> → <strong>Add</strong> → <strong>Add custom MCP server</strong>。',
      '名称填 <strong>ForeverLink</strong>，粘贴服务器地址，认证选 <strong>OAuth</strong>，再点 <strong>Create</strong>。',
      '如果出现 <strong>Install</strong> 就点击它，再点 <strong>Connect</strong>。授权成功后，新开对话输入 <code>@ForeverLink</code>。',
    ],
    desktop: '使用 ChatGPT 桌面应用？也可以上传 <a href="/download/plugin">ForeverLink-plugin.zip</a>。',
  },
}

// Claude: upload the plugin first; the prefilled connector link (Open Claude) is the fallback.
export function claudeSteps(lang) {
  if (lang === 'en') return [
    '<a href="/download/plugin">Download ForeverLink-plugin.zip</a>, then open <strong>Customize → Plugins → Add → Upload plugin</strong> and choose it.',
    'Open ForeverLink, click <strong>Connect</strong> under Connectors, to open ForeverLink in your browser.',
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
      'Gemini custom apps are US only, for ages 18+ with a personal Google account.',
      'At gemini.google.com, open <strong>Settings → Connected Apps → Custom apps → Add a custom app</strong>.',
      'Copy and paste the server URL. If asked for a name, enter <strong>ForeverLink</strong>. Connect to open the ForeverLink consent page.',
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
      '仅限美国、18 岁以上、个人谷歌账号。',
      '在 gemini.google.com 打开 <strong>Settings → Connected Apps → Custom apps → Add a custom app</strong>，粘贴服务器地址。如需填写名称，填 <strong>ForeverLink</strong>。发起连接后会打开 ForeverLink 授权页。',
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
    helper: (windows, mac) => `Install the helper first: <a href="${windows}">Windows</a> · <a href="${mac}">Mac</a>`,
    approve: 'Approve <em>on your computer</em>',
    approveLine: 'Three clicks, on the computer where you play.',
    consent: 'Connect ForeverLink to your AI',
    approveButton: 'Approve on this computer',
    helperTitle: 'Connect to your AI app',
    character: 'Level 60 Hunter',
    allow: 'Allow and connect',
    connect: 'Connect',
    stuck: 'Button did nothing?',
    pairing: ['Open <strong>ForeverLink Pairing</strong> on the computer where you play and get a pairing code.',
      'Paste it on the consent page, click <strong>Continue</strong>, then <strong>Allow read access</strong>.'],
    ask: 'Just <em>ask</em>',
    askLine: 'Start a new chat and ask about your character.',
    askAlt: 'A chat answer about Demohunter’s gear, marked ForeverLink · read-only',
  },
  zh: {
    picker: '选择你的 AI',
    add: name => `${name}：<em>添加 ForeverLink</em>`,
    helper: (windows, mac) => `先在玩游戏的电脑上安装助手：<a href="${windows}">Windows</a> · <a href="${mac}">Mac</a>`,
    approve: '在电脑上<em>批准</em>',
    approveLine: '在玩游戏的电脑上，点三下就好。',
    consent: '将 ForeverLink 连接到 AI 助手',
    approveButton: '在这台电脑上批准',
    helperTitle: '连接 AI 助手',
    character: '60 级猎人',
    allow: '允许并连接',
    connect: '连接',
    stuck: '点了没反应？',
    pairing: ['在玩游戏的电脑上打开 <strong>ForeverLink Pairing</strong>，获取配对码。',
      '把配对码填到授权页，点<strong>「继续」</strong>，再点<strong>「允许读取」</strong>。'],
    ask: '好了，<em>直接问</em>',
    askLine: '新开一个对话，问问你的角色。',
    askAlt: '示例对话：回答上方显示 ForeverLink · 只读，内容是 Demohunter 的装备',
  },
}

function approvalScreens(c) {
  const character = `<span class="char"><b>Demohunter</b> · ${c.character}</span>`
  return `<ol class="screens">
    <li class="screen"><span class="addr">mcp.wowforeverlink.com</span><strong>${c.consent}</strong><span class="fake-btn">${c.approveButton}</span></li>
    <li class="screen local"><span class="addr">127.0.0.1:47615</span><strong>${c.helperTitle}</strong>${character}<span class="fake-btn">${c.allow}</span></li>
    <li class="screen"><span class="addr">mcp.wowforeverlink.com</span><strong>${c.consent}</strong>${character}<span class="fake-btn">${c.connect}</span></li>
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

export function connectFlow(t, {ids, logos, appHref, mcpUrl, tag = 'h3', pictures = {}, helper = true}) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const c = flowCopy[lang]
  const prefix = lang === 'en' ? '' : '/zh'
  const line = helper ? c.helper(prefix + '/download/windows/start', prefix + '/download/mac/start') : ''
  const panel = id => {
    const name = t.appNames[id]
    const card = `<div class="card add-card">${needsUrl.has(id) ? copyUrl(lang, t.urlLabel, mcpUrl) : ''}<ol class="steps">${t.apps[id].map(step => `<li>${step}</li>`).join('')}</ol>${t.fallback[id] ? `<p class="fallback">${t.fallback[id]}</p>` : ''}<a class="btn ghost" href="${appHref(id)}" rel="noopener">${logos[id]}${t.open(name)} ↗</a></div>`
    const picture = pictures[id]
    return `<div class="panel p-${id}">${block({tag, title: c.add(name), line, aside: picture ? card : '', visual: picture ?? card, cls: picture ? 'pictured' : ''})}</div>`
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
    windowsArt: 'Windows SmartScreen highlights More info and Run anyway, then ForeverLink Pairing opens',
    mac: 'Open Terminal, paste this line and press <strong>Return</strong>.',
    macArt: 'Terminal shows the setup command, the verification message, and the completed installation',
    restart: 'If WoW is open, quit and reopen it.',
    craft: 'Using my known recipes and materials, what should I craft and how many should I post based on today’s prices and recent sales?',
    stuck: 'Stuck?',
    trouble: ['Character missing? Open <strong>ForeverLink Pairing</strong>, then restart WoW.',
      'No character data? Turn on the ForeverLink connector in the chat, or type <code>/flk guide</code> in WoW.'],
    pictures: {},
  },
  zh: {
    title: 'ForeverLink 新手教程',
    heading: 'ForeverLink <em>新手教程</em>',
    description: '先安装助手，再把 ForeverLink 加到 AI，最后在玩游戏的电脑上批准。AI 只能读取你的《魔兽世界：无限》角色数据。',
    armory: '暂时不想装？先用英雄榜',
    hosting: '自部署或纯本地',
    os: '操作系统',
    install: '安装<em>助手</em>',
    windows: '打开 <strong>ForeverLinkSetup.exe</strong>。如果弹出安全提示，点<strong>「更多信息」</strong>→<strong>「仍要运行」</strong>。',
    windowsButton: '下载 ForeverLinkSetup.exe',
    windowsArt: 'Windows 安全提示中的「更多信息」和「仍要运行」按钮，以及随后打开的配对页',
    mac: '打开「终端」，粘贴这行命令并按<strong>回车</strong>。',
    macArt: '终端显示安装命令、校验提示和安装完成的信息',
    restart: '如果游戏开着，请完全退出再重新打开。',
    askLine: '新开一个对话。豆包先选<strong>「工作」</strong>模式。',
    craft: '结合我会的配方、手头的材料和拍卖行的价格与销量，今天该做什么、挂多少？',
    stuck: '卡住了？',
    trouble: ['没找到角色？打开 <strong>ForeverLink Pairing</strong>，再重启游戏。',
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
      <div class="panel p-windows">${block({tag: 'h2', title: g.install, line: g.windows, aside: `<a class="btn gold" href="/download/windows">${g.windowsButton}</a>${restart}`, visual: shot('install', g.windowsArt, false)})}</div>
      <div class="panel p-mac">${block({tag: 'h2', title: g.install, line: g.mac, aside: copyValue(lang, 'mac', macCommand, 'guide-code') + restart, visual: shot('mac2', g.macArt)})}</div>
    </div>
  </section>
  <section class="guide-step" id="guide-assistant">
    ${connectFlow(t, {ids, logos, appHref, mcpUrl, tag: 'h2', pictures, helper: false})}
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
