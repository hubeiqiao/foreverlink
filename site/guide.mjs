// Web copy follows the in-game guide and the labels in ForeverLink Pairing.
export const macCommand = 'curl -fsSL https://wowforeverlink.com/mac | bash'

const copyLabels = {
  en: {copy: 'Copy', copied: 'Copied', url: 'server URL', mac: 'Mac install command'},
  zh: {copy: '复制', copied: '已复制', url: '服务器地址', mac: 'Mac 安装命令', name: '连接器名称', kimi: 'Kimi 插件提示词', json: 'WorkBuddy JSON 配置'},
}
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')

export function copyValue(lang, kind, value, format = '') {
  const labels = copyLabels[lang]
  const text = escapeText(value)
  const wrapper = format === 'pre' || format === 'guide-prompt' ? 'div' : 'span'
  const content = format === 'pre' ? `<pre>${text}</pre>`
    : format === 'guide-prompt' ? `<p class="guide-prompt">${text}</p>`
    : `<code${format ? ` class="${format}"` : ''}${kind === 'url' ? ' tabindex="0"' : ''}>${text}</code>`
  return `<${wrapper} class="copy-value copy-${kind}${format === 'guide-code' ? ' copy-guide-code' : ''}">${content}<button type="button" class="copy-button" aria-label="${labels.copy} ${labels[kind]}" data-copied="${labels.copied}" hidden><span aria-live="polite">${labels.copy}</span></button></${wrapper}>`
}

export function copyUrl(lang, label, url) {
  return `<div class="url"><small>${label}</small>${copyValue(lang, 'url', url)}</div>`
}

// Claude: upload the plugin first; the prefilled connector link (Open Claude) is the fallback.
export function claudeSteps(lang) {
  if (lang === 'en') return [
    '<a href="/download/plugin">Download ForeverLink-plugin.zip</a>, then open <strong>Customize → Plugins → Add → Upload plugin</strong> and choose it.',
    'Open ForeverLink, click <strong>Connect</strong> under Connectors, then <strong>Allow read access</strong>.',
  ]
  return [
    '<a href="/download/plugin">下载 ForeverLink-plugin.zip</a>，再打开 <strong>Customize → Plugins → Add → Upload plugin</strong> 选择它。',
    '打开 ForeverLink，在 Connectors 下点<strong>「Connect」</strong>，再点<strong>「允许读取」</strong>。',
  ]
}

export function claudeFallback(lang, mcpUrl) {
  return lang === 'en'
    ? `No upload option? Click <strong>Open Claude</strong>, check that the server URL is <code>${mcpUrl}</code>, then <strong>Continue</strong>, <strong>Connect</strong> and <strong>Allow read access</strong>.`
    : `没有上传选项？点<strong>「打开 Claude」</strong>，核对服务器地址是 <code>${mcpUrl}</code>，再点<strong>「Continue」</strong>、<strong>「Connect」</strong>和<strong>「允许读取」</strong>。`
}

const remoteNetworkNote = '需要能访问 Gemini / Grok 的网络。'
export const remoteAssistantSteps = {
  en: {
    gemini: [
      'Gemini custom apps are US only, for ages 18+ with a personal Google account.',
      'At gemini.google.com, open <strong>Settings → Connected Apps → Custom apps → Add a custom app</strong>.',
      'Copy and paste the server URL. If asked for a name, enter <strong>ForeverLink</strong>. Sign in and click <strong>Allow read access</strong>.',
    ],
    grok: [
      'On a paid Grok plan, go to grok.com/connectors and choose <strong>New Connector → Custom</strong>.',
      'Copy and paste the server URL, sign in, and click <strong>Allow read access</strong>.',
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
      '在 gemini.google.com 打开 <strong>Settings → Connected Apps → Custom apps → Add a custom app</strong>，粘贴服务器地址。如需填写名称，填 <strong>ForeverLink</strong>。登录后点<strong>「允许读取」</strong>。',
      remoteNetworkNote,
    ],
    grok: [
      '使用 Grok 付费套餐，在 grok.com/connectors 打开 <strong>New Connector → Custom</strong>，粘贴服务器地址，登录后点<strong>「允许读取」</strong>。',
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
  en: '“Which character can you see, when was it last updated, and which of my gear has no enchant?”',
  zh: '「你能看到我的哪个角色？什么时候更新的？哪几件装备没附魔？」',
}

const restart = {
  en: 'If WoW was open during setup, fully quit and reopen it. Otherwise, log in and type /reload.',
  zh: '如果安装时魔兽世界开着，请完全退出再重新启动；否则，登录游戏后输入 /reload。',
}
const installRestart = lang => `<p>${restart[lang].replace('/reload', '<code>/reload</code>')}</p>`

export const guideCopy = {
  en: {
    title: 'ForeverLink setup guide',
    description: 'Connect an AI assistant to your WoW Forever character in five steps. It can read your character data and can’t change anything in the game.',
    plan: 'ChatGPT requires a paid plan on the web. Otherwise, use Claude, Gemini or Grok.',
    armory: `Don't want to install anything yet? <a href="/?source=armory#start">Try the Armory first</a>: gear, talents, stats and professions, updated after you log out.`,
    os: 'Operating system',
    assistant: 'AI assistant',
    headings: ['Download the helper', 'Install the helper', 'Approve in your browser', 'Add ForeverLink to your AI', 'Click “Allow read access”'],
    macHeadings: ['Open Terminal', 'Paste one line and press Return'],
    download: ['The ForeverLinkSetup.exe download button and the completed download',
      '<p>Download ForeverLink Setup on the computer where you play WoW Forever.</p><a class="btn gold" href="/download/windows">Download ForeverLinkSetup.exe</a>'],
    install: ['Windows SmartScreen highlights More info and Run anyway, then ForeverLink Pairing opens',
      `<p>Double-click <strong>ForeverLinkSetup.exe</strong> from this site or the <a href="https://github.com/hubeiqiao/foreverlink/releases">official GitHub releases</a>. If Windows SmartScreen appears, click <strong>More info</strong>, check the file name, then click <strong>Run anyway</strong>.</p>${installRestart('en')}`],
    mac1: ['Spotlight shows Terminal after pressing Command and Space',
      '<p>Press <strong>Command + Space</strong>, type <strong>Terminal</strong>, and press Return.</p>'],
    mac2: ['Terminal shows the setup command, the verification message, and the completed installation',
      `<p>Paste this command into Terminal and press Return. It verifies the download and installs the helper and addon.</p>${copyValue('en', 'mac', macCommand, 'guide-code')}${installRestart('en')}`],
    approve: ['ForeverLink Pairing shows the example character Demohunter and the two browser-linking buttons',
      '<p>On the <strong>ForeverLink Pairing</strong> page, check that it shows your character. Click <strong>Approve and link this browser</strong>, then <strong>Confirm link</strong> on the page that opens.</p><p>Desktop apps that open this browser can use the same link. If your AI runs in a different web browser, choose <strong>AI in a different web browser? Copy link</strong> on the pairing page before confirming and open the link in that browser.</p><p>If you closed the page, double-click <strong>ForeverLink Pairing</strong> on your desktop.</p>'],
    apps: {
      chatgpt: ['Custom connector fallback in ChatGPT: choose OAuth, then Create, Install and Connect',
        '<p>In ChatGPT on the web, open <strong>Plugins → Add → Upload plugin archive</strong> and choose <strong>ForeverLink-plugin.zip</strong>. Click <strong>Install</strong>, then <strong>Connect</strong>.</p><a class="btn gold" href="/download/plugin">Download ForeverLink-plugin.zip</a><p>No upload option? The illustration shows the fallback. Use <strong>Add custom MCP server</strong> with the server URL and <strong>OAuth</strong>.</p>'],
    },
    claudeArt: 'Custom connector fallback in Claude: the prefilled ForeverLink form, then Continue and Connect',
    claudeArtNote: 'The illustration shows the custom connector fallback.',
    server: 'Server URL',
    consent: ['The ForeverLink consent page shows Demohunter and highlights Allow read access',
      '<p>When you connect, your browser opens a ForeverLink page. Check your character, click <strong>Allow read access</strong>, and return to your AI.</p><p>This also covers your other characters on the same WoW account. To ask about a different one, log in to that character first.</p>'],
    askHeading: 'Just ask',
    ask: ['An example chat shows the ForeverLink read-only indicator above a character-specific answer',
      `<p>Start a new chat. In ChatGPT, type <code>@ForeverLink</code> first. In Claude, make sure the ForeverLink connector is on. In other assistants, start a chat with the ForeverLink connector enabled.</p><p>Try asking ${firstQuestion.en} Look for <strong>ForeverLink · read-only</strong> above the answer.</p><p>Once you’ve opened your profession window and scanned the auction house, try “What should I craft for gold at today’s prices?”</p>`],
    troubleHeading: 'Stuck?',
    trouble: [`No ForeverLink page opened: the game may be covering it, switch to your browser. Character not listed: open ForeverLink Pairing on your desktop. ${restart.en} Generic answers: in ChatGPT, start with @ForeverLink.`,
      '<p>If the answer has no character data, check that the ForeverLink connector is enabled in the chat. In ChatGPT, start with <code>@ForeverLink</code>.</p><p>Type <code>/flk guide</code> in WoW chat to reopen the in-game guide.</p>'],
  },
  zh: {
    title: 'ForeverLink 新手教程',
    description: '五步让 AI 助手读懂你的《魔兽世界：无限》角色。AI 只能读取角色数据，无法更改游戏里的内容。',
    plan: 'ChatGPT 网页版需要付费套餐。没有的话，可以用豆包或 Claude。',
    armory: '暂时不想装软件？<a href="/zh?source=armory#start">先用英雄榜试试</a>：装备、天赋、属性和专业，下线后更新。',
    os: '操作系统',
    assistant: 'AI 助手',
    headings: ['下载助手', '安装助手', '在浏览器里批准', '在 AI 里添加 ForeverLink', '点「允许读取」'],
    macHeadings: ['打开「终端」', '粘贴命令并回车'],
    download: ['ForeverLinkSetup.exe 下载按钮和下载完成提示',
      '<p>在玩《魔兽世界：无限》的电脑上下载 ForeverLink 安装程序。</p><a class="btn gold" href="/download/windows">下载 ForeverLinkSetup.exe</a>'],
    install: ['Windows 安全提示中的「更多信息」和「仍要运行」按钮，以及随后打开的配对页',
      `<p>双击从本站或 <a href="https://github.com/hubeiqiao/foreverlink/releases">GitHub 官方发布页</a>下载的 <strong>ForeverLinkSetup.exe</strong>。如果 Windows 弹出安全提示，点<strong>「更多信息」</strong>，核对文件名，再点<strong>「仍要运行」</strong>。</p>${installRestart('zh')}`],
    mac1: ['按下 Command 和空格后，在聚焦搜索中找到「终端」',
      '<p>按 <strong>Command + 空格</strong>，输入<strong>「终端」</strong>并回车。</p>'],
    mac2: ['终端显示安装命令、校验提示和安装完成的信息',
      `<p>把这行命令粘贴到终端并回车。它会校验下载文件，再安装助手和插件。</p>${copyValue('zh', 'mac', macCommand, 'guide-code')}${installRestart('zh')}`],
    approve: ['配对页显示示例角色 Demohunter，并标出「批准并关联此浏览器」和「确认关联」',
      '<p>在<strong>「ForeverLink 配对」</strong>页确认是你的角色，点<strong>「批准并关联此浏览器」</strong>，再在打开的页面点<strong>「确认关联」</strong>。</p><p>豆包、千问办公、Kimi 工作电脑版都用这个浏览器。只有 AI 在另一个浏览器的网页里，才在确认前点<strong>「AI 在另一个浏览器的网页里？复制链接」</strong>，然后去那个浏览器打开链接。</p><p>如果关掉了配对页，双击桌面上的 <strong>ForeverLink Pairing</strong>。</p>'],
    apps: {
      doubao: ['豆包电脑版的自定义连接器表单和「去授权」按钮',
        `<p>在豆包电脑版打开<strong>「插件·技能·伙伴 → 添加 → 新建自定义连接器」</strong>。名称填 ${copyValue('zh', 'name', 'ForeverLink')}，类型选 <strong>HTTP</strong>，填入服务器地址。</p><p>点<strong>「保存」</strong>，再在列表里点<strong>「去授权」</strong>。</p>`],
      qwen: ['千问办公依次标出「添加」「允许读取」和自定义连接器开关',
        `<p>在千问办公电脑版打开<strong>「扩展 → 连接器 → 添加 → 手动填写配置」</strong>。类型选 <strong>Streamable HTTP</strong>，名称填 ${copyValue('zh', 'name', 'foreverlink')}，填入服务器地址。</p><p>点<strong>「添加」</strong>，弹出网页立刻点<strong>「允许读取」</strong>，再到<strong>「已安装 → 自定义」</strong>打开开关。</p>`],
      kimi: ['Kimi 工作依次展示创建插件、发送提示词和安装 ForeverLink',
        '<p>在 Kimi 工作中新建任务，输入 <code>/plugin</code>，选<strong>「创建插件」</strong>。发送这段话：</p>',
        '<p>创建后，进入<strong>「插件 → 个人 → ForeverLink → 安装」</strong>。之后跳到地址以 <code>127.0.0.1</code> 开头的网页是正常的。</p>'],
      chatgpt: ['ChatGPT 自定义连接器备用流程：选中 OAuth，再点 Create、Install 和 Connect',
        '<p>在 ChatGPT 网页版打开 <strong>Plugins → Add → Upload plugin archive</strong>，选择 <strong>ForeverLink-plugin.zip</strong>，再依次点 <strong>Install → Connect</strong>。</p><a class="btn gold" href="/download/plugin">下载 ForeverLink-plugin.zip</a><p>没有上传选项？图中展示的是备用流程。选 <strong>Add custom MCP server</strong>，填入服务器地址，Authentication 选 <strong>OAuth</strong>。</p>'],
    },
    claudeArt: 'Claude 自定义连接器备用流程：打开已填好的 ForeverLink 表单，再点 Continue 和 Connect',
    claudeArtNote: '图中展示的是自定义连接器备用流程。',
    server: '服务器地址',
    consent: ['ForeverLink 授权页显示示例角色 Demohunter，并高亮「允许读取」',
      '<p>连接时，浏览器会打开 ForeverLink 授权页。确认是你的角色后，点<strong>「允许读取」</strong>，再回到 AI。</p><p>授权也覆盖同一个魔兽账号下的其他角色。想问哪个角色，就先登录哪个。</p>'],
    askHeading: '好了，直接问',
    ask: ['豆包示例对话中的「工作」模式，以及回答上方的 ForeverLink 只读标识',
      `<p>在 AI 里新开一个对话。豆包先选<strong>「工作」</strong>模式，ChatGPT 先输入 <code>@ForeverLink</code>，千问办公确认 <code>foreverlink</code> 的开关已打开，Kimi 工作直接在对话里问。</p><p>试着问${firstQuestion.zh}回答上方出现 <strong>ForeverLink · 只读</strong>，就说明连上了。</p><p>先打开专业窗口、扫一次拍卖行，再问「按我的专业和图纸，现在做什么最赚金币？」</p>`],
    troubleHeading: '卡住了？',
    trouble: [`没弹出授权网页：网页可能被游戏挡在后面，切到浏览器看看。网页里没有我的角色：打开桌面上的 ForeverLink Pairing。${restart.zh}AI 答非所问：豆包选「工作」模式，ChatGPT 先输入 @ForeverLink。`,
      '<p>在游戏聊天框输入 <code>/flk guide</code>，随时重看游戏内的教程。</p>'],
  },
}

export function guideBody(t, {mcpUrl, appHref, kimiPrompt, logos, feedback, os = 'windows'}) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const g = guideCopy[lang]
  const platforms = {windows: 'Windows', mac: 'Mac'}
  const appPictures = {
    ...g.apps,
    claude: [
      g.claudeArt,
      `${claudeSteps(lang).map(step => `<p>${step}</p>`).join('')}<a class="btn gold" href="/download/plugin">${lang === 'en' ? 'Download' : '下载'} ForeverLink-plugin.zip</a><p>${claudeFallback(lang, mcpUrl)} ${g.claudeArtNote}</p><a class="btn ghost" href="${appHref('claude')}" rel="noopener">${logos.claude}${t.open(t.appNames.claude)} ↗</a>`,
    ],
  }
  const apps = [...Object.keys(appPictures), ...Object.keys(remoteAssistantSteps[lang])]
  const inputs = (group, ids, selected = ids[0]) => ids.map(id => `<input class="sr" type="radio" name="${group}" id="${group}-${id}"${id === selected ? ' checked' : ''}>`).join('')
  const labels = (group, ids, label) => `<div class="tablist">${ids.map(id => `<label for="${group}-${id}">${label(id)}</label>`).join('')}</div>`
  const picture = (id, [alt, copy, after], panel = '', extra = '') => {
    const src = `/guide/${id}-${lang}.webp`
    return `<div class="guide-row${panel ? ` guide-choice p-${panel}` : ''}">
  <div class="guide-copy">${copy}${extra}${after ?? ''}</div>
  <img class="guide-art" src="${src}" width="1024" height="512"${id === 'download' ? '' : ' loading="lazy"'} alt="${alt}">
</div>`
  }
  const heading = (i, label = g.headings[i]) => `<h2 class="guide-heading"><span>${i + 1}.</span> ${label}</h2>`
  return `<main class="wrap guide">
  <div class="guide-intro"><h1>${g.title}</h1><p>${g.description}</p><p>${g.plan}</p><p>${g.armory}</p></div>
  <div class="guide-step tabs" id="install" role="group" aria-label="${g.os}">
    ${inputs('os', Object.keys(platforms), os)}
    ${labels('os', Object.keys(platforms), id => platforms[id])}
    <div class="panels">
      <div class="guide-choice p-windows">
        <div>
          ${heading(0)}
          ${picture('download', g.download)}
        </div>
        <section class="guide-step">
          ${heading(1)}
          ${picture('install', g.install)}
        </section>
      </div>
      <div class="guide-choice p-mac">
        <div>
          ${heading(0, g.macHeadings[0])}
          ${picture('mac1', g.mac1)}
        </div>
        <section class="guide-step">
          ${heading(1, g.macHeadings[1])}
          ${picture('mac2', g.mac2)}
        </section>
      </div>
    </div>
  </div>
  <section class="guide-step">
    ${heading(2)}
    ${picture('approve', g.approve)}
  </section>
  <section class="guide-step">
    ${heading(3)}
    <div class="tabs" role="group" aria-label="${g.assistant}">
      ${inputs('app', apps)}
      ${labels('app', apps, id => (logos[id] ?? '') + t.appNames[id])}
      <div class="panels">
        ${copyUrl(lang, g.server, mcpUrl)}
        ${Object.entries(appPictures).map(([id, content]) => picture(id, content, id, id === 'kimi' ? copyValue(lang, 'kimi', kimiPrompt, 'guide-prompt') : '')).join('\n')}
        ${Object.entries(remoteAssistantSteps[lang]).map(([id, instructions]) => `<div class="guide-choice p-${id}">
          <div class="guide-copy">${instructions.map(step => `<p>${step}</p>`).join('')}<a class="btn ghost" href="${appHref(id)}" rel="noopener">${t.open(t.appNames[id])} ↗</a></div>
        </div>`).join('\n')}
      </div>
    </div>
    <p class="guide-more"><a href="${t.path}#connect">${otherAssistants[lang]}</a></p>
  </section>
  <section class="guide-step">
    ${heading(4)}
    ${picture('consent', g.consent)}
  </section>
  <section class="guide-step">
    <h2 class="guide-heading">${g.askHeading}</h2>
    ${picture('ask', g.ask)}
  </section>
  <section class="guide-step">
    <h2 class="guide-heading">${g.troubleHeading}</h2>
    ${picture('trouble', g.trouble)}
    <p class="guide-more">${feedback}</p>
  </section>
</main>`
}
