// Checks the wowforeverlink.com homepage Worker: routes, headers, both languages, the six setup
// guides, the required disclaimer, and wording the site must never use.
import assert from 'node:assert/strict'
import {verifySiteDownloads} from '../server/deploy.mjs'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, mkdtempSync, rmSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {handle} from '../site/router.mjs'
import {MCP_URL} from '../site/pages.mjs'
import {tools} from '../server/tool-query.mjs'

const hero = await readFile(new URL('../site/assets/hero.jpg', import.meta.url))
const font = await readFile(new URL('../site/assets/cinzel.woff2', import.meta.url))
const get = (path, init = {}, host = 'wowforeverlink.com') => handle(new Request(`https://${host}${path}`, init), {hero, font})
const executableScripts = html => [...html.matchAll(/<script\b(?! type="application\/ld\+json")([^>]*)>([\s\S]*?)<\/script>/g)]
  .map(([, attributes, script]) => [attributes, script])
const windowsStart = '/download/windows/start'
const macStart = '/download/mac/start'
const page = async path => {
  const response = await get(path)
  assert.equal(response.status, 200, path)
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8', path)
  const csp = response.headers.get('Content-Security-Policy')
  assert.match(csp, /default-src 'none'/, path)
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff', path)
  const html = await response.text()
  assert.ok(csp.split('; ').includes("script-src-attr 'none'"), path)
  const scriptDirectives = csp.split('; ').filter(directive => directive.startsWith('script-src '))
  const scripts = executableScripts(html)
  const pathname = new URL(path, 'https://wowforeverlink.com').pathname.replace(/\/$/, '') || '/'
  if (['/zh/privacy', windowsStart, '/zh' + windowsStart].includes(pathname)) {
    assert.deepEqual(scripts, [], path)
    assert.deepEqual(scriptDirectives, [], path)
  } else {
    const isHome = ['/', '/zh', '/index.html'].includes(pathname)
    assert.equal(scripts.length, isHome ? 2 : 1, path)
    const hashes = scripts.map(([attributes, script]) => {
      assert.equal(attributes, '', path)
      return "'sha256-" + createHash('sha256').update(script).digest('base64') + "'"
    })
    assert.deepEqual(scriptDirectives, [`script-src ${hashes.join(' ')}`], path)
  }
  return html
}

const en = await page('/')
const zh = await page('/zh')
const privacy = await page('/zh/privacy')
const guideEn = await page('/guide')
const guideZh = await page('/zh/guide')
const downloadWinEn = await page(windowsStart)
const downloadWinZh = await page('/zh' + windowsStart)
const downloadMacEn = await page(macStart)
const downloadMacZh = await page('/zh' + macStart)
const oldFlow = /Approve and link this browser|Confirm link|AI in a different web browser\? Copy link|批准并关联此浏览器|确认关联|AI 在另一个浏览器的网页里？复制链接/i
for (const html of [en, zh, guideEn, guideZh]) {
  assert.doesNotMatch(html, oldFlow)
  assert.doesNotMatch(html, /<video |"@type":"VideoObject"|<meta property="og:video"/)
}
const mainlandApps = /Doubao|Qwen|Kimi|WorkBuddy|CodeBuddy/i
for (const html of [en, guideEn]) assert.doesNotMatch(html, mainlandApps)
for (const html of [zh, guideZh]) {
  for (const name of ['豆包', '千问办公', 'Kimi 工作']) assert.ok(html.includes(name), name)
}
assert.ok(zh.includes('WorkBuddy') && guideZh.includes('WorkBuddy'))

const remoteApps = [
  ['gemini', 'Gemini', 'https://gemini.google.com/', 'Settings → Connected Apps → Custom apps → Add a custom app'],
  ['grok', 'Grok', 'https://grok.com/connectors', 'New Connector → Custom'],
  ['perplexity', 'Perplexity', 'https://www.perplexity.ai/', 'Settings → Connectors → + Custom connector → Remote'],
  ['lechat', 'Le Chat by Mistral', 'https://chat.mistral.ai/', 'Connectors → + Add Connector → Custom MCP Connector'],
]
const fallbackEn = 'Any other assistant that supports remote MCP with OAuth: add the server URL and sign in.'
const fallbackZh = '其他支持远程 MCP（OAuth 登录）的助手：添加服务器地址并登录即可。'
const networkNote = '需要能访问 Gemini / Grok 的网络。'
const geminiEligibility = 'US only, for ages 18+ with a personal Google account.'
for (const [html, order, fallback, localized] of [
  [en, ['chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'lechat'], fallbackEn, false],
  [zh, ['doubao', 'qwen', 'kimi', 'chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'lechat', 'workbuddy'], fallbackZh, true],
  [guideEn, ['chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'lechat'], fallbackEn, false],
  [guideZh, ['doubao', 'qwen', 'kimi', 'chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'lechat', 'workbuddy'], fallbackZh, true],
]) {
  assert.deepEqual([...html.matchAll(/<label for="app-([a-z]+)">/g)].map(([, id]) => id), order)
  assert.equal(html.split(fallback).length, 2)
  assert.equal(html.includes(networkNote), localized)
  assert.ok(html.includes(localized ? '仅限美国、18 岁以上、个人谷歌账号' : geminiEligibility))
  assert.ok(html.includes(localized ? 'Perplexity Pro 或更高套餐' : 'Perplexity Pro or higher'))
  assert.ok(html.includes(localized ? '客户端密钥留空' : 'leave the client secret empty'))
  for (const [id, name, url, menus] of remoteApps) {
    assert.ok(html.includes(`<label for="app-${id}">${name}</label>`))
    assert.ok(html.includes(`href="${url}"`))
    assert.ok(html.includes(menus))
  }
}
const claudeUrl = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=ForeverLink&connectorUrl=${encodeURIComponent(MCP_URL)}`
for (const [path, html, count] of [['/', en, 1], ['/zh', zh, 1], ['/guide', guideEn, 1], ['/zh/guide', guideZh, 1]]) {
  const links = [...html.matchAll(/<a\b[^>]*\bhref="(https:\/\/claude\.ai[^"]*)"/g)]
  assert.deepEqual(links.map(([, href]) => href.replaceAll('&amp;', '&')), Array(count).fill(claudeUrl), path)
}
assert.equal(await page('/zh/'), zh)
assert.equal(await page('/index.html'), en)
const sharedScripts = executableScripts(en)
assert.ok(sharedScripts[0][1].includes('navigator.clipboard.writeText'))
assert.ok(sharedScripts[0][1].includes("document.execCommand('copy')"))
assert.deepEqual(executableScripts(zh), sharedScripts)
for (const html of [guideEn, guideZh, downloadMacEn, downloadMacZh]) assert.deepEqual(executableScripts(html), sharedScripts.slice(0, 1))
for (const [prefix, lang, win, mac, copy] of [
  ['', 'en', downloadWinEn, downloadMacEn, ['Download didn’t start? Try again', 'More info', 'Run anyway', 'Return']],
  ['/zh', 'zh', downloadWinZh, downloadMacZh, ['下载没开始？点此重试', '更多信息', '仍要运行', '回车']],
]) {
  assert.ok(win.includes('<meta http-equiv="refresh" content="1; url=/download/windows">'), lang)
  assert.ok(win.includes(`class="download-retry" href="/download/windows" download>${copy[0]}</a>`), lang)
  assert.ok(win.includes(`/guide/install-${lang}.webp`), lang)
  for (const label of copy.slice(1, 3)) assert.ok(win.includes(label), lang)
  assert.doesNotMatch(mac, /http-equiv="refresh"/, lang)
  assert.ok(mac.includes(`<strong>${copy[3]}</strong>`), lang)
  for (const html of [win, mac]) {
    assert.ok(html.includes(`class="btn gold choose-ai" href="${prefix || '/'}#connect"`), lang)
    assert.match(html, /<h1>[^<]*ForeverLink[^<]*<\/h1>/)
  }
}
for (const [home, guidePath, answer, feature, count, topics, lead, gameTitle, headings] of [
  [en, '/guide', 'Onyxia defeated in 3:42.', 'Boss fight reviews', `${tools.length} read-only tools`, ['boss fight review', 'raid review', 'raid readiness', 'auctions'], /Ask ChatGPT, Claude or Gemini/, 'WoW Forever', ['Install the helper', 'Add ForeverLink to your AI', 'Approve on your computer']],
  [zh, '/zh/guide', '用时 3 分 42 秒，击败奥妮克希亚。', '首领战复盘', `${tools.length} 个只读工具`, ['首领战复盘', '团队复盘', '团本准备', '拍卖行'], /让豆包、Kimi、ChatGPT 或 Claude/, '《魔兽世界：无限》', ['安装助手', '在 AI 里添加 ForeverLink', '在玩游戏的电脑上批准']],
]) {
  const hero = home.split('<section class="hero">')[1].split('</section>')[0]
  const prefix = home === en ? '' : '/zh'
  assert.ok(hero.includes(`class="btn gold download-primary" href="${guidePath}"`))
  assert.ok(hero.includes(`href="${prefix}${windowsStart}" data-download-os="windows" hidden`))
  assert.ok(hero.includes(`href="${prefix}${macStart}" data-download-os="mac" hidden`))
  assert.doesNotMatch(hero, /windows-next|mac-command|hero-mac|data-downloaded|ForeverLinkSetup\.exe|\/guide\/install-/)
  assert.doesNotMatch(hero, /href="#hosting"|class="(?:quick-start|connect-steps|check)"/)
  assert.doesNotMatch(hero, /github\.com/)
  assert.match(hero, /id="demo-fight"[^>]* checked>/)
  assert.ok(hero.includes(`<p class="ans"><strong>${answer}</strong>`))
  assert.ok(hero.includes(`<li><b>${feature}</b>`))
  const lang = home === en ? 'en' : 'zh'
  const intro = hero.match(/<p class="sub">(.*?)<\/p>/)[1]
  assert.match(intro, lead)
  assert.ok(intro.includes(`<span class="game-title">${gameTitle}</span>`), lang)
  const connect = home.match(/<section id="connect">([\s\S]*?)<\/section>/)[1]
  assert.doesNotMatch(connect, /connect-steps/, lang)
  assert.deepEqual([...connect.matchAll(/<h3(?: [^>]*)?>([^<]+)<\/h3>/g)].map(match => match[1]), headings, lang)
  assert.match(home, lang === 'en' ? /href="\/#hosting">Self-host<\/a>/ : /href="\/zh#hosting">自部署<\/a>/)
  for (const topic of topics) {
    assert.ok(hero.includes(`ForeverLink · ${topic} · ${lang === 'en' ? 'read-only' : '只读'}`), topic)
  }
  assert.doesNotMatch(hero, /combat · encounters/)
  const answers = home.match(/<section id="answers">([\s\S]*?)<\/section>/)[1]
  const cards = [...answers.matchAll(/class="cell".+?<h3>([^<]+)<\/h3><p>([^<]+)<\/p>/g)]
  assert.equal(cards.length, 8, lang)
  assert.deepEqual(cards.slice(0, 2).map(([, heading, question]) => [heading, question]), lang === 'en'
    ? [['Boss fight review', 'How did my last boss fight go?'], ['Raid review', 'How did my raid do on the last boss?']]
    : [['首领战复盘', '我上一场首领战打得怎么样？'], ['团队复盘', '上一个首领我们团打得怎么样？']])
  assert.ok(home.includes(count), count)
  const macGuide = await page(guidePath + '?os=mac#install')
  assert.match(macGuide, /id="install"/)
  assert.match(macGuide, /id="os-mac" checked>/)
  assert.match(macGuide, /curl -fsSL https:\/\/wowforeverlink\.com\/mac \| bash/)
}
const feedback = {
  en: 'Questions or bugs? Open an issue on <a href="https://github.com/hubeiqiao/foreverlink/issues">GitHub</a> or message <a href="https://x.com/hubeiqiao">@hubeiqiao on X</a>.',
  zh: '有问题欢迎反馈：在 <a href="https://github.com/hubeiqiao/foreverlink/issues">GitHub</a> 提 issue，或在 <a href="https://x.com/hubeiqiao">X 上找 @hubeiqiao</a>。',
}
for (const [lang, home, guide] of [['en', en, guideEn], ['zh', zh, guideZh]]) {
  const faq = home.split('<section id="faq">')[1].split('</section>')[0]
  assert.ok(faq.trimEnd().endsWith(`<p class="note">${feedback[lang]}</p>\n</div>`), lang)
  const lastStep = guide.split('<section class="guide-step" id="guide-trouble">').at(-1)
  assert.ok(lastStep.includes(`<p class="guide-more">${feedback[lang]}</p>\n  </section>\n</main>`), lang)
}

for (const {lang, home, guide, homePath, first, craft, prerequisites, armory, features, plan, restart} of [
  {
    lang: 'en', home: en, guide: guideEn, homePath: '/',
    first: 'Which character can you see, when was it last updated, and which of my gear has no enchant?',
    craft: 'What should I craft for gold at today’s prices?',
    prerequisites: 'opened your profession window and scanned the auction house',
    armory: 'Which of my gear has no enchant?', features: ['Gear', 'Talents', 'Stats', 'Professions'],
    plan: /paid plan/g, restart: 'If WoW was open during setup, fully quit and reopen it. Otherwise, log in and type ',
  },
  {
    lang: 'zh', home: zh, guide: guideZh, homePath: '/zh',
    first: '你能看到我的哪个角色？什么时候更新的？哪几件装备没附魔？',
    craft: '按我的专业和图纸，现在做什么最赚金币？',
    prerequisites: '先打开专业窗口、扫一次拍卖行',
    armory: '我哪几件装备没附魔？', features: ['装备', '天赋', '属性', '专业技能'],
    plan: /ChatGPT 网页版需要付费套餐/g, restart: '如果安装时魔兽世界开着，请完全退出再重新启动；否则，登录游戏后输入 ',
  },
]) {
  const intro = guide.match(/<div class="guide-intro">([\s\S]*?)<\/div>/)[1]
  const link = `${homePath}?source=armory#start`
  assert.ok(intro.includes(`href="${link}"`), lang)
  assert.match(intro, lang === 'en' ? /Claude, Gemini or Grok/ : /豆包或 Claude/)
  assert.equal((intro.match(plan) ?? []).length, 1, lang)
  assert.equal((guide.match(plan) ?? []).length, 1, lang)
  const armoryHome = await page(link)
  assert.match(armoryHome, /id="src-armory" checked>/)
  assert.doesNotMatch(armoryHome, /id="src-addon" checked>/)
  assert.match(home, /id="src-addon" checked>/)
  const armoryRoute = armoryHome.match(/<div class="route r-armory">([\s\S]*?)<\/ul><\/div>/)[1]
  assert.ok(armoryRoute.includes(armory), lang)
  assert.doesNotMatch(armoryRoute, /\b(?:bags?|bank|quests?|gold)\b|背包|银行|任务|金币/i)
  assert.ok(armoryRoute.includes(`<ul class="gets">${features.map(feature => `<li>${feature}</li>`).join('')}`), lang)
  const ask = guide.match(/<section class="guide-step" id="guide-ask">([\s\S]*?)<\/section>/)[1]
  assert.ok(ask.indexOf(first) >= 0 && ask.indexOf(first) < ask.indexOf(prerequisites), lang)
  assert.ok(ask.indexOf(prerequisites) < ask.indexOf(craft), lang)
  for (const pic of ['install', 'mac2']) {
    const illustration = guide.match(new RegExp(`<img class="guide-art" src="/guide/${pic}-${lang}\\.webp"[^>]*>`))[0]
    const copy = guide.split(illustration)[0].split('<div class="guide-copy">').at(-1)
    assert.ok(copy.includes(`<p>${restart}<code>/reload</code>${lang === 'en' ? '.' : '。'}</p>`), pic)
  }
}

const mac = 'curl -fsSL https://wowforeverlink.com/mac | bash'
const config = `{"mcpServers": {"foreverlink": {"type": "http", "url": "${MCP_URL}"}}}`
const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8')
const localConfig = readme.split('### Local client setup')[1].match(/```json\n([\s\S]+?)\n```/)[1]
const sourceCommands = 'git clone https://github.com/hubeiqiao/foreverlink.git && cd foreverlink\nnpm ci'
const hostingSnippets = [
  ['deploy', `${sourceCommands}\nnpm run deploy -- --self-host`],
  ['upload', 'python3 companion/companion.py --once\npython3 companion/launch_agent.py --install'],
  ['source', sourceCommands],
  ['stdio', localConfig],
]
for (const [lang, home, guide, anchors] of [
  ['en', en, guideEn, ['#self-hosted-cloudflare-setup', '#local-client-setup']],
  ['zh', zh, guideZh, ['#自托管-cloudflare-设置', '#本地客户端设置']],
]) {
  const hosting = home.match(/<section id="hosting">([\s\S]*?)<\/section>/)[1]
  assert.equal((hosting.match(/<article class="host-card/g) ?? []).length, 3, lang)
  for (const anchor of ['#connect', ...anchors]) assert.ok(hosting.includes(`href="${anchor}`) || hosting.includes(`${anchor}"`), anchor)
  assert.ok(guide.includes(`href="${lang === 'en' ? '/' : '/zh'}#hosting"`), lang)
  for (const [kind, value] of hostingSnippets) {
    assert.ok(hosting.includes(`copy-${kind}"><pre tabindex="0">${value.replaceAll('&', '&amp;')}</pre>`), kind)
  }
}
const prompt = `把远程 MCP 服务器 ${MCP_URL} 做成个人插件。id 用 foreverlink，显示名称用 ForeverLink。服务器使用标准 MCP OAuth 登录，不要设置 token 或 header。验证通过后，把它注册到我的个人插件市场。`
for (const [path, html, lang, expected] of [
  ['/', en, 'en', [['mac', mac], ['url', MCP_URL], ...hostingSnippets]],
  ['/zh', zh, 'zh', [['mac', mac], ['url', MCP_URL], ['name', 'ForeverLink'], ['name', 'foreverlink'], ['kimi', prompt], ['json', config], ...hostingSnippets]],
  ['/guide', guideEn, 'en', [['mac', mac], ['url', MCP_URL]]],
  ['/zh/guide', guideZh, 'zh', [['mac', mac], ['url', MCP_URL], ['name', 'ForeverLink'], ['name', 'foreverlink'], ['kimi', prompt], ['json', config]]],
  [macStart, downloadMacEn, 'en', [['mac', mac]]],
  ['/zh' + macStart, downloadMacZh, 'zh', [['mac', mac]]],
]) {
  const controls = [...html.matchAll(/class="copy-value copy-(\w+)[^"]*"><(code|pre|p)\b[^>]*>([^<]+)<\/\2><button type="button" class="copy-button" aria-label="([^"]+)" data-copied="([^"]+)" hidden><span aria-live="polite">([^<]+)<\/span><\/button>/g)]
  assert.deepEqual(controls.map(([, kind, , value]) => [kind, value.replaceAll('&amp;', '&')]), expected, path)
  assert.equal((html.match(/class="copy-button"/g) ?? []).length, controls.length, path)
  const [copy, copied] = lang === 'en' ? ['Copy', 'Copied'] : ['复制', '已复制']
  for (const [, , , , label, confirmation, button] of controls) {
    assert.match(label, new RegExp(`^${copy} .+`), path)
    assert.equal(button, copy, path)
    assert.equal(confirmation, copied, path)
  }
  for (const command of ['/flk guide', '/reload', '@ForeverLink', '/plugin']) {
    assert.doesNotMatch(html, new RegExp(`<code[^>]*>${command}</code>\\s*<button`), path)
  }
  assert.doesNotMatch(html.match(/<div class="faq">[\s\S]*?<\/section>/)?.[0] ?? '', /class="copy-button"/, path)
}

// Use the same optional Chrome setup as check-cloud.mjs.
async function checkSetupInChrome() {
  const require = createRequire(import.meta.url)
  let chromium
  try { chromium = require(process.env.FOREVERLINK_PLAYWRIGHT || 'playwright-core').chromium }
  catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND' || process.env.FOREVERLINK_PLAYWRIGHT) throw error
    console.log('site browser check skipped: Playwright is unavailable')
    return
  }
  const executablePath = [process.env.FOREVERLINK_CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', chromium.executablePath()].find(file => file && existsSync(file))
  if (!executablePath) {
    console.log('site browser check skipped: Chrome or Chromium is unavailable')
    return
  }
  const browser = await chromium.launch({executablePath, headless: true})
  try {
    const origin = 'https://wowforeverlink.com'
    const sitePage = async options => {
      const context = await browser.newContext(options)
      const page = await context.newPage()
      await page.route('**/*', async route => {
        const url = new URL(route.request().url())
        if (url.origin !== origin) return route.abort()
        if (url.pathname === '/download/windows') {
          return route.fulfill({body: 'synthetic installer fixture', headers: {
            'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="ForeverLinkSetup.exe"',
          }})
        }
        const response = await get(url.pathname + url.search)
        await route.fulfill({status: response.status, headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer())})
      })
      return page
    }
    for (const {width, platform, touch, os, javaScriptEnabled = true, reducedMotion = 'no-preference'} of [
      {width: 1440, platform: 'Windows', touch: 0, os: 'windows'},
      {width: 1440, platform: 'MacIntel', touch: 0, os: 'mac'},
      {width: 375, platform: 'Windows', touch: 0, os: 'windows'},
      {width: 375, platform: 'MacIntel', touch: 0, os: 'mac'},
      {width: 375, platform: 'MacIntel', touch: 5},
      {width: 1440, platform: 'Linux x86_64', touch: 0},
      {width: 375, javaScriptEnabled: false, reducedMotion: 'reduce'},
    ]) {
      const homepage = await sitePage({viewport: {width, height: 900}, isMobile: width === 375, javaScriptEnabled, reducedMotion})
      if (javaScriptEnabled) await homepage.addInitScript(({platform, touch, os}) => {
        // Windows exercises User-Agent Client Hints, while Mac and iPad use the legacy platform.
        Object.defineProperty(navigator, 'userAgentData', {value: os === 'windows' ? {platform} : undefined})
        Object.defineProperty(navigator, 'platform', {value: os === 'windows' ? 'Linux' : platform})
        Object.defineProperty(navigator, 'maxTouchPoints', {value: touch})
        Object.defineProperty(navigator, 'clipboard', {value: {writeText: async text => { window.copied = text }}})
      }, {platform, touch, os})
      for (const [path, guidePath, labels] of [
        ['/', '/guide', ['Setup guide', 'Download for Windows', 'Download for macOS']],
        ['/zh', '/zh/guide', ['查看安装教程', '下载 Windows 版', '下载 macOS 版']],
      ]) {
        await homepage.goto(origin + path, {waitUntil: 'domcontentloaded'})
        const prefix = path === '/' ? '' : path
        assert.ok(await homepage.locator('.hero .game-title').evaluate(title => {
          return getComputedStyle(title).whiteSpace === 'nowrap' && title.getClientRects().length === 1 &&
            getComputedStyle(title.parentElement).textWrapStyle === 'balance'
        }), `${path} ${width}`)
        const cta = homepage.locator('.download-primary')
        assert.equal(await cta.textContent(), labels[os === 'windows' ? 1 : os === 'mac' ? 2 : 0], path)
        const href = os ? prefix + (os === 'windows' ? windowsStart : macStart) : guidePath
        assert.equal(await cta.evaluate(link => link.href), new URL(href, origin + path).href, path)
        assert.equal(await cta.locator('svg').count(), 1, path)
        if (width === 375) assert.equal((await cta.boundingBox()).width, (await homepage.locator('.hero-actions').boundingBox()).width)
        assert.equal(await homepage.locator('.download-note').isVisible(), !os, path)
        for (const platform of ['windows', 'mac']) {
          assert.equal(await homepage.locator(`[data-download-os="${platform}"]`).isVisible(), Boolean(os && platform !== os), path)
        }
        if (os && width === 1440) {
          const alternate = homepage.locator('[data-download-os]:visible')
          if (os === 'windows') {
            await alternate.click()
            assert.equal(homepage.url(), origin + prefix + macStart)
          } else {
            const [download] = await Promise.all([homepage.waitForEvent('download'), alternate.click()])
            assert.equal(download.suggestedFilename(), 'ForeverLinkSetup.exe')
            assert.equal(homepage.url(), origin + prefix + windowsStart)
          }
          await homepage.goto(origin + path, {waitUntil: 'domcontentloaded'})
        }
        const answer = homepage.locator('#demo-panel-fight .ans')
        assert.ok(await answer.isVisible(), path)
        if (reducedMotion !== 'reduce') {
          assert.ok(await homepage.locator('.rot').evaluate(el => {
            const animation = el.getAnimations()[0]
            const clip = el.parentElement.getBoundingClientRect()
            const rows = [...el.children]
            animation.pause()
            return [0, 2999, 3000, 5999, 6000, 8999, 9000, 11999].every(time => {
              animation.currentTime = time
              const visible = rows.filter(row => {
                const box = row.getBoundingClientRect()
                return box.bottom > clip.top + 0.1 && box.top < clip.bottom - 0.1
              })
              return visible.length === 1 && visible[0] === rows[Math.floor(time / 3000)]
            })
          }), path)
        }
        assert.ok(await answer.evaluate(el => {
          const style = getComputedStyle(el)
          return style.animationName === 'none' && style.opacity === '1' &&
            getComputedStyle(el.closest('.stage')).animationName === 'none' &&
            getComputedStyle(el.closest('.stage')).opacity === '1'
        }), path)
        assert.ok(await homepage.evaluate(() => document.documentElement.scrollWidth === innerWidth), path)
        for (const id of ['raid', 'ready', 'auction', 'fight']) {
          await homepage.locator(`label[for="demo-${id}"]`).click()
          const panels = homepage.locator('.demo:visible')
          assert.equal(await panels.count(), 1, path)
          assert.equal(await panels.getAttribute('id'), `demo-panel-${id}`, path)
          assert.ok(await panels.evaluate(panel => panel.scrollWidth <= panel.clientWidth), path)
        }
        await homepage.locator('#demo-fight').press('ArrowRight')
        assert.ok(await homepage.locator('#demo-panel-raid').isVisible(), path)
        if (os === 'windows') {
          const [download] = await Promise.all([homepage.waitForEvent('download'), cta.click()])
          assert.equal(download.suggestedFilename(), 'ForeverLinkSetup.exe')
          assert.equal(homepage.url(), origin + prefix + windowsStart)
          const next = homepage.locator('.download-page')
          assert.equal(await next.locator('img').getAttribute('src'), `/guide/install-${path === '/' ? 'en' : 'zh'}.webp`, path)
          assert.equal(await next.locator('.choose-ai').getAttribute('href'), `${path}#connect`, path)
          const image = await next.locator('.smartscreen-art').boundingBox()
          assert.ok(image.width >= (width === 375 ? 300 : 500), path)
          const [retry] = await Promise.all([homepage.waitForEvent('download'), next.locator('.download-retry').click()])
          assert.equal(retry.suggestedFilename(), 'ForeverLinkSetup.exe')
        } else if (os === 'mac') {
          await cta.click()
          assert.equal(homepage.url(), origin + prefix + macStart)
          const next = homepage.locator('.download-page')
          const command = next.locator('pre')
          assert.ok(await command.isVisible(), path)
          assert.equal(await command.textContent(), mac, path)
          assert.ok(await command.evaluate(el => {
            const style = getComputedStyle(el)
            el.scrollLeft = el.scrollWidth
            return style.whiteSpace === 'pre' && style.overflowX === 'auto' &&
              (el.scrollWidth === el.clientWidth || el.scrollLeft > 0)
          }), path)
          await next.locator('.copy-button').click()
          assert.equal(await homepage.evaluate(() => window.copied), mac, path)
          assert.equal(await next.locator('.choose-ai').getAttribute('href'), `${path}#connect`, path)
        } else {
          await cta.click()
          assert.equal(homepage.url(), origin + guidePath)
          if (!javaScriptEnabled) {
            const [download] = await Promise.all([homepage.waitForEvent('download'),
              homepage.locator('.p-windows a[href="/download/windows"]').click()])
            assert.equal(download.suggestedFilename(), 'ForeverLinkSetup.exe')
            const [automatic] = await Promise.all([homepage.waitForEvent('download'), homepage.goto(origin + prefix + windowsStart)])
            assert.equal(automatic.suggestedFilename(), 'ForeverLinkSetup.exe')
            assert.equal(homepage.url(), origin + prefix + windowsStart)
            assert.ok(await homepage.locator('.download-retry').isVisible(), path)
            await homepage.goto(origin + prefix + macStart)
            assert.equal(await homepage.locator('.download-page pre').textContent(), mac, path)
          }
        }
      }
      await homepage.context().close()
    }
    for (const viewportWidth of [375, 1440]) {
      const rendered = await sitePage({viewport: {width: viewportWidth, height: 820}, isMobile: viewportWidth === 375})
      await rendered.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {value: {
          writeText: async value => { window.copyValue = value },
        }})
      })
      for (const path of ['/', '/zh', '/guide', '/zh/guide']) {
        await rendered.goto(origin + path)
        assert.equal(await rendered.locator('.copy-button[hidden]').count(), 0, path)
        const button = rendered.locator('.url .copy-button')
        assert.ok(await button.isVisible(), path)
        const hit = viewportWidth === 375 ? 44 : 40
        const {width, height} = await button.boundingBox()
        assert.ok(width >= hit && height >= hit, path)
        assert.ok(await rendered.locator('.url code').evaluate(code =>
          getComputedStyle(code).whiteSpace === 'nowrap' && code.scrollWidth <= code.clientWidth), path)
        const appTabs = rendered.locator('.tablist:has(label[for="app-claude"])')
        assert.ok(await appTabs.evaluate(el => el.scrollWidth <= el.clientWidth), path)
        assert.ok(await appTabs.locator('label').evaluateAll(labels =>
          labels.every(label => label.scrollWidth <= label.clientWidth)), path)
        assert.ok(await rendered.evaluate(() => document.documentElement.scrollWidth) === viewportWidth, path)
        assert.ok(await rendered.locator('.auth .addr').evaluateAll(addresses =>
          addresses.every(address => {
            const style = getComputedStyle(address)
            const availableHeight = address.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
            return availableHeight <= parseFloat(style.lineHeight) + 1 && address.scrollWidth <= address.clientWidth
          })), path)
        await rendered.locator('label[for="app-chatgpt"]').click()
        assert.ok(await rendered.locator('.p-chatgpt').isVisible(), path)
        await rendered.locator('label[for="app-claude"]').click()
        const claudePanel = rendered.locator('.p-claude')
        const claudeButton = claudePanel.getByRole('link', {name: /Open Claude|打开 Claude/})
        assert.ok(await claudeButton.isVisible(), path)
        assert.equal(await claudeButton.getAttribute('href'), claudeUrl, path)
        assert.match(await claudePanel.textContent(), /Continue.*Connect/s, path)
        assert.ok(await appTabs.locator('label').evaluateAll((labels, hit) =>
          labels.every(label => label.offsetHeight >= hit && label.offsetWidth >= hit), hit), path)
        if (path === '/' || path === '/zh') {
          const hostCards = rendered.locator('.host-card')
          const first = await hostCards.first().boundingBox()
          const second = await hostCards.nth(1).boundingBox()
          assert.equal(first.y === second.y, viewportWidth === 1440, path)
          for (const [kind, expected] of hostingSnippets) {
            const block = rendered.locator(`#hosting .copy-${kind}`)
            const pre = block.locator('pre')
            assert.ok(await pre.evaluate(element => {
              const style = getComputedStyle(element)
              const overflows = element.scrollWidth > element.clientWidth
              element.scrollLeft = element.scrollWidth
              return style.whiteSpace === 'pre' && style.overflowX === 'auto' && (!overflows || element.scrollLeft > 0)
            }), `${path} ${viewportWidth} ${kind}`)
            const copy = block.locator('button')
            assert.ok(await copy.isVisible(), kind)
            assert.ok((await copy.boundingBox()).height >= hit, kind)
            assert.ok(await copy.evaluate(button => {
              const codeBox = button.previousElementSibling.getBoundingClientRect()
              const buttonBox = button.getBoundingClientRect()
              return buttonBox.top >= codeBox.bottom - 0.5 && Math.abs(buttonBox.right - codeBox.right) <= 0.5
            }), `${path} ${viewportWidth} ${kind}`)
            await copy.click()
            assert.equal(await rendered.evaluate(() => window.copyValue), expected, kind)
          }
        }
        for (const [id, name, url, menus] of remoteApps) {
          await rendered.locator(`label[for="app-${id}"]`).click()
          const panel = rendered.locator(`.p-${id}`)
          const open = panel.getByRole('link', {name: new RegExp(name)})
          assert.ok(await open.isVisible(), path)
          assert.equal(await open.getAttribute('href'), url, path)
          assert.ok((await panel.textContent()).includes(menus), path)
          assert.ok(await button.isVisible(), path)
          assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth), path)
        }
      }
      for (const [guide, home] of [['/guide', '/'], ['/zh/guide', '/zh']]) {
        await rendered.goto(origin + guide)
        await rendered.locator('.guide-intro a[href*="source=armory"]').click()
        assert.equal(rendered.url(), origin + home + '?source=armory#start')
        assert.ok(await rendered.locator('.r-armory').isVisible(), home)
        assert.equal(await rendered.locator('.r-addon').isVisible(), false, home)
        assert.equal(await rendered.locator('.approval').isVisible(), false, home)
        await rendered.locator('label[for="src-addon"]').click()
        assert.ok(await rendered.locator('.r-addon').isVisible(), home)
        assert.ok(await rendered.locator('.approval').isVisible(), home)
      }
      await rendered.context().close()
    }
    console.log('site browser ok: bilingual 375/1440 px platform links, installer pages and no-JS downloads, demos, setup and hosting')
  } finally {
    await browser.close()
  }
}

const pictureGuides = [
  {
    html: guideEn, lang: 'en', tag: 'en', home: '/', path: '/guide', other: '/zh/guide',
    apps: ['chatgpt', 'claude'],
    macHeadings: ['Open Terminal', 'Paste one line and press Return'],
    headings: ['Download the helper', 'Install the helper', 'Add ForeverLink to your AI'],
    disclaimer: 'Unofficial fan project by Just Joe Technologies Inc., not affiliated with or endorsed by Blizzard Entertainment.',
  },
  {
    html: guideZh, lang: 'zh', tag: 'zh-CN', home: '/zh', path: '/zh/guide', other: '/guide',
    apps: ['doubao', 'kimi', 'chatgpt', 'claude'],
    macHeadings: ['打开「终端」', '粘贴命令并回车'],
    headings: ['下载助手', '安装助手', '在 AI 里添加 ForeverLink'],
    disclaimer: 'Just Joe Technologies Inc. 的非官方玩家项目，与暴雪娱乐无关，也未获其认可。',
  },
]
for (const home of [en, zh]) {
  assert.equal((home.match(/<a href="\/download\/plugin">/g) ?? []).length, 2, 'ChatGPT and Claude steps download the plugin')
  assert.equal((home.match(/<p class="fallback">/g) ?? []).length, 2, 'one fallback line each for ChatGPT and Claude')
}
for (const {html, lang, tag, home, path, other, apps, headings, macHeadings, disclaimer} of pictureGuides) {
  assert.ok(html.includes(`<html lang="${tag}">`), path)
  assert.ok(html.includes(`<link rel="canonical" href="https://wowforeverlink.com${path}">`), path)
  assert.ok(html.includes(`<a href="${other}" hreflang=`), 'switch to the other picture guide')
  assert.ok(html.includes(`href="${home}#connect"`), 'use the localized home setup for other assistants')
  const homeHtml = home === '/' ? en : zh
  assert.ok(homeHtml.includes(`class="guide-entry" href="${path}"`), 'home setup links to the picture guide')
  assert.ok(homeHtml.includes(`<a class="hide" href="${path}"`), 'home desktop nav links to the picture guide')
  const images = html.match(/<img class="guide-art"[^>]*>/g) ?? []
  const imageIds = ['download', 'install', 'mac1', 'mac2', ...apps, 'ask']
  assert.equal(images.length, imageIds.length, path)
  for (const id of imageIds) {
    const src = `/guide/${id}-${lang}.webp`
    const img = images.find(image => image.includes(`src="${src}"`))
    assert.ok(img, src)
    assert.match(img, /width="1024" height="512".*alt="[^"]+"/, src)
    assert.equal(img.includes('loading="lazy"'), id !== 'download', src)
    assert.ok(existsSync(new URL(`../site/public${src}`, import.meta.url)), src)
  }
  const guideHeadings = [...html.matchAll(/<h2 class="guide-heading">([^<]+)<\/h2>/g)].map(match => match[1])
  assert.deepEqual(guideHeadings.slice(0, 5), [...headings.slice(0, 2), ...macHeadings, headings[2]])
  assert.doesNotMatch(html, /<h2 class="guide-heading"><span>/, path)
  assert.doesNotMatch(html, /src="\/guide\/(?:approve|consent|trouble|qwen)-/, path)
  assert.ok(html.includes(`<code tabindex="0">${MCP_URL}</code>`), 'selectable MCP URL')
  assert.ok(html.includes('curl -fsSL https://wowforeverlink.com/mac | bash'), 'Mac command')
  assert.ok(html.includes('href="/download/windows"'), 'Windows download')
  assert.ok(html.includes('<a class="btn gold" href="/download/plugin">'), 'AI plugin download')
  assert.ok(html.includes('Upload plugin archive') && html.includes('Add custom MCP server'), 'plugin upload first, custom MCP server as the fallback')
  assert.ok(html.includes('<code>/flk guide</code>'), 'reopen the in-game guide')
  assert.ok(html.match(/<footer>[\s\S]*<\/footer>/)?.[0].includes(disclaimer), path)
}

{
  const path = '/guide/approve-zh.webp'
  const url = `https://wowforeverlink.com${path}`
  const bytes = await readFile(new URL(`../site/public${path}`, import.meta.url))
  const files = {fetch: async request => {
    assert.equal(request.url, url)
    return new Response(request.method === 'HEAD' ? null : bytes, {headers: {'Content-Length': String(bytes.length)}})
  }}
  const response = await handle(new Request(url), {files})
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Content-Type'), 'image/webp')
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=2592000')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
}

for (const [language, path] of [
  [null, '/guide'], ['en-US,en;q=0.9,zh-CN;q=0.8', '/guide'],
  ['zh-CN,zh;q=0.9,en;q=0.8', '/zh/guide'], ['en;q=0.5,zh-TW;q=0.9', '/zh/guide'],
  ['fr,zh;q=0', '/guide'],
]) {
  const response = await get('/go', language ? {headers: {'Accept-Language': language}} : {})
  assert.equal(response.status, 302)
  assert.equal(response.headers.get('Location'), `https://wowforeverlink.com${path}`)
  assert.equal(response.headers.get('Vary'), 'Accept-Language')
}

assert.match(en, /<html lang="en">/)
assert.match(zh, /<html lang="zh-CN">/)
assert.match(privacy, /<html lang="zh-CN">/)
assert.match(en, /<ul class="feats"><li><b>Boss fight reviews<\/b>.*?<li><b>Read-only<\/b>.*?<li><b>Near-live<\/b>/s)
assert.match(zh, /<ul class="feats"><li><b>首领战复盘<\/b>.*?<li><b>只读<\/b>.*?<li><b>近实时<\/b>/s)
assert.doesNotMatch(en, /read-only and live|>live</i, 'say near-live, not live')
assert.match(en, /<h1>.*<span class="wf">WoW Forever<\/span>.*<\/h1>/s)
assert.match(zh, /<h1>.*<span class="wf">魔兽世界：无限<\/span>.*<\/h1>/s)
assert.ok(!zh.replace(/<script[\s\S]*?<\/script>|<head>[\s\S]*?<\/head>/g, '').includes('WoW Forever'), 'zh body uses 魔兽世界：无限')
for (const html of [en, zh]) {
  const ldJson = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])
  const types = ldJson['@graph'].map(node => node['@type'])
  for (const type of ['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage']) assert.ok(types.includes(type), type)
  const faq = ldJson['@graph'].find(node => node['@type'] === 'FAQPage').mainEntity
  assert.equal(faq.length, (html.match(/<details class="reveal"/g) || []).length)
  assert.match(html, /<meta name="twitter:title"/)
}
assert.match(en, /Unofficial fan project by Just Joe Technologies Inc\., not affiliated with or endorsed by Blizzard Entertainment\./)
assert.match(zh, /与暴雪娱乐无关/)
assert.match(privacy, /与暴雪娱乐无关/)

for (const html of [en, zh]) {
  assert.ok(html.includes(MCP_URL), 'MCP URL')
  assert.match(html, /<strong>ForeverLink Pairing<\/strong>/)
  assert.doesNotMatch(html, /http:\/\/127\.0\.0\.1:47615/)
  assert.ok(html.includes('https://mcp.wowforeverlink.com/icon.png'), 'brand icon')
}
for (const [html, names] of [[en, ['ChatGPT', 'Claude', ...remoteApps.map(([, name]) => name)]], [zh, ['ChatGPT', 'Claude', 'WorkBuddy', '豆包', '千问办公', 'Kimi']]]) {
  for (const app of names) assert.match(html, new RegExp(`<label for="app-[a-z]+">(?:<svg[\\s\\S]*?</svg>|<img[^>]*>)?[^<]*${app}`), app)
  for (const site of ['curseforge.com/wow/addons/foreverlink', 'addons.wago.io/addons/foreverlink', 'wowinterface.com/downloads/info27374']) {
    assert.ok(html.includes(site), site)
  }
  for (const id of ['answers', 'start', 'connect', 'addons', 'data']) assert.ok(html.includes(`id="${id}"`), id)
  assert.ok(html.includes('https://github.com/hubeiqiao/foreverlink'), 'GitHub')
  const policyPrefix = html === zh ? '/zh' : 'https://mcp.wowforeverlink.com'
  assert.ok(html.includes(`href="${policyPrefix}/terms"`), 'terms')
  assert.ok(html.includes(`href="${policyPrefix}/support"`), 'support')
  // Game icons load from the icon CDN; the repository holds none.
  assert.match(html, /src="https:\/\/wow\.zamimg\.com\/images\/wow\/icons\/large\/inv_misc_bag_08\.jpg"/)
  assert.ok(html.includes('url("/hero.jpg")') && html.includes('/fonts/cinzel.woff2'), 'hero and font')
}
assert.ok(en.includes('https://mcp.wowforeverlink.com/privacy'), 'English privacy')
for (const path of ['/zh/terms', '/zh/support']) {
  const localized = await get(path)
  assert.equal(localized.status, 302)
  assert.equal(localized.headers.get('Location'), 'https://mcp.wowforeverlink.com' + path)
}

assert.ok(zh.includes('href="/zh/privacy"'), 'Chinese privacy')
assert.match(en, /Allow read access/)
assert.match(zh, /允许读取/)
assert.match(zh, /「工作」模式/)
for (const html of [en, zh]) {
  for (const slug of ['questie', 'auctionator', 'journalator', 'syndicator', 'bagbrother', 'bagnon', 'dungeonsforever', 'nova-instance-tracker', 'atlasloot-continued', 'attune', 'tamed']) {
    assert.ok(html.includes(`href="https://www.curseforge.com/wow/addons/${slug}"`), slug)
  }
  for (const app of ['https://chatgpt.com', ...(html === zh ? ['https://www.workbuddy.cn/', 'https://www.doubao.com/download/desktop', 'https://qwenwork.cn/', 'https://www.kimi.com/products/download'] : [])]) {
    assert.ok(html.includes(`href="${app}"`), app)
  }
}

// Never call Forever a private server or mention a realm.
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
assert.equal(pkg.scripts.site, 'node server/deploy.mjs --site')
for (const [name, html] of Object.entries({en, zh, privacy, guideEn, guideZh})) {
  assert.doesNotMatch(html, /private server|私服|\brealms?\b/i, name)
}

// Routing
let response = await get('/connect?x=1', {}, 'www.wowforeverlink.com')
assert.equal(response.status, 301)
assert.equal(response.headers.get('Location'), 'https://wowforeverlink.com/connect?x=1')
for (const path of ['/privacy', '/terms', '/support', '/icon.png']) {
  response = await get(path)
  assert.equal(response.status, 302, path)
  assert.equal(response.headers.get('Location'), 'https://mcp.wowforeverlink.com' + path)
}
for (const path of ['/mcp', '/authorize', '/token', '/register', '/.well-known/oauth-authorization-server']) {
  assert.equal((await get(path)).status, 404, path)
}
response = await get('/hero.jpg')
assert.equal(response.headers.get('Content-Type'), 'image/jpeg')
assert.deepEqual(Buffer.from(await response.arrayBuffer()), hero)
response = await get('/fonts/cinzel.woff2')
assert.equal(response.headers.get('Content-Type'), 'font/woff2')
assert.match(response.headers.get('Cache-Control'), /immutable/)
assert.match((await get('/')).headers.get('Content-Security-Policy'), /img-src 'self' https:\/\/mcp\.wowforeverlink\.com https:\/\/wow\.zamimg\.com https:\/\/glama\.ai; font-src 'self'; media-src 'self'/)
response = await get('/', {method: 'POST', body: 'x'})
assert.equal(response.status, 405)
response = await get('/', {method: 'HEAD'})
assert.equal(response.status, 200)
assert.equal(await response.text(), '')
assert.match(await (await get('/robots.txt')).text(), /User-agent: GPTBot\nAllow: \/[\s\S]*Sitemap: https:\/\/wowforeverlink\.com\/sitemap\.xml/)
const llmsTxt = await get('/llms.txt')
assert.match(llmsTxt.headers.get('Content-Type'), /text\/markdown/)
const llmsBody = await llmsTxt.text()
assert.match(llmsBody, /### Claude[\s\S]*### Gemini[\s\S]*### Grok[\s\S]*### Perplexity[\s\S]*### Le Chat by Mistral/)
for (const [, , , menus] of remoteApps) assert.ok(llmsBody.includes(menus))
assert.ok(llmsBody.includes(geminiEligibility))
assert.match(llmsBody.split('## FAQ')[0].trimEnd(), /Any other assistant that supports remote MCP with OAuth: add the server URL and sign in\.$/)
assert.match(llmsBody, /^# ForeverLink\n\n> /)
assert.ok(llmsBody.includes('https://mcp.wowforeverlink.com/mcp') && !/<[a-z]/.test(llmsBody))
assert.match(llmsBody, /## Setup[\s\S]*\/download\/windows[\s\S]*Approve on this computer[\s\S]*Allow and connect[\s\S]*Get a pairing code[\s\S]*\/flk guide[\s\S]*## Connect an assistant/)
assert.doesNotMatch(llmsBody, oldFlow)
assert.ok(llmsBody.includes('Windows details (https://github.com/hubeiqiao/foreverlink/blob/main/docs/WINDOWS.md)'))
assert.doesNotMatch(llmsBody, mainlandApps)
assert.doesNotMatch(llmsBody, /ForeverLinkCopy|foreverlinkCopy|Copied/)
assert.ok(llmsBody.includes('Questions or bugs? Open an issue on GitHub (https://github.com/hubeiqiao/foreverlink/issues) or message @hubeiqiao on X (https://x.com/hubeiqiao).'))
assert.ok(llmsBody.includes('有问题欢迎反馈：在 GitHub (https://github.com/hubeiqiao/foreverlink/issues) 提 issue，或在 X 上找 @hubeiqiao (https://x.com/hubeiqiao)。'))
const sitemap = await (await get('/sitemap.xml')).text()
assert.match(sitemap, /hreflang="zh-CN" href="https:\/\/wowforeverlink\.com\/zh"/)
assert.match(sitemap, /<loc>https:\/\/wowforeverlink\.com\/zh\/privacy<\/loc>/)
for (const {path} of pictureGuides) {
  const url = `https://wowforeverlink.com${path}`
  assert.ok(llmsBody.includes(url), url)
  const item = sitemap.split('<url>').find(entry => entry.startsWith(`<loc>${url}</loc>`))
  assert.ok(item, url)
  for (const [lang, alternate] of [['en', '/guide'], ['zh-CN', '/zh/guide'], ['x-default', '/guide']]) {
    assert.ok(item.includes(`hreflang="${lang}" href="https://wowforeverlink.com${alternate}"`), `${path} ${lang}`)
  }
}
for (const base of [windowsStart, macStart]) {
  for (const variant of [base, '/zh' + base]) {
    const item = sitemap.split('<url>').find(entry => entry.startsWith(`<loc>https://wowforeverlink.com${variant}</loc>`))
    assert.ok(item?.includes(`hreflang="en" href="https://wowforeverlink.com${base}"`), variant)
    assert.ok(item.includes(`hreflang="zh-CN" href="https://wowforeverlink.com/zh${base}"`), variant)
  }
}

// The English policy links the translation, and both describe self-hosted and local setups.
const policy = await readFile(new URL('../cloud/privacy.html', import.meta.url), 'utf8')
assert.ok(policy.includes('https://wowforeverlink.com/zh/privacy'))
assert.match(policy, /Self-hosted and local setups/)
assert.match(privacy, /自托管与本地模式/)

for (const html of [await (await get('/')).text(), await (await get('/zh')).text()]) {
  assert.ok(html.includes('<a class="glama" href="https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink"><img src="https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink/badges/score.svg" alt="ForeverLink MCP connector on Glama"'))
}

// Range requests on the film (Safari needs 206).
{
  const {readFileSync} = await import('node:fs')
  const bytes = readFileSync(new URL('../site/public/media/film-en.mp4', import.meta.url))
  const methods = []
  const files = {fetch: async req => {
    methods.push(req.method)
    if (new URL(req.url).pathname !== '/media/film-en.mp4') return new Response('no', {status: 404})
    return new Response(req.method === 'HEAD' ? null : bytes, {headers: {'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length)}})
  }}
  const at = (range, path = '/media/film-en.mp4') => handle(new Request(`https://wowforeverlink.com${path}`, {headers: range ? {Range: range} : {}}), {files})
  let r = await at('bytes=0-1')
  assert.equal(r.status, 206); assert.equal(r.headers.get('Content-Range'), `bytes 0-1/${bytes.length}`); assert.equal((await r.arrayBuffer()).byteLength, 2)
  r = await at('bytes=100-')
  assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, bytes.length - 100)
  r = await at('bytes=-10')
  assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 10)
  assert.equal((await at(`bytes=${bytes.length}-`)).status, 416)
  r = await at(null)
  assert.equal(r.status, 200); assert.equal(r.headers.get('Accept-Ranges'), 'bytes')
  assert.equal((await at(null, '/media/nope.mp4')).status, 404)
  const head = await handle(new Request('https://wowforeverlink.com/media/film-en.mp4', {method: 'HEAD'}), {files})
  assert.equal(methods.at(-1), 'HEAD')
  assert.equal(head.headers.get('Content-Length'), String(bytes.length))
  assert.equal(await head.text(), '')
}

for (const [lang, home, guide, [approve, allow, finish, fallback]] of [
  ['en', en, guideEn, ['Approve on this computer', 'Allow and connect', 'Back in the browser, click <strong>Connect</strong>', 'Click <strong>Continue</strong>, check your character, then click <strong>Allow read access</strong>']],
  ['zh', zh, guideZh, ['在这台电脑上批准', '允许并连接', '回到浏览器，点<strong>「连接」</strong>', '点<strong>「继续」</strong>，核对角色后再点<strong>「允许读取」</strong>']],
]) {
  for (const html of [home, guide]) {
    const auth = html.indexOf('<div class="auth" aria-hidden="true">')
    assert.ok(auth >= 0, lang)
    const start = html.indexOf(approve)
    assert.ok(html.indexOf('id="app-chatgpt"') < start && start < html.indexOf(allow) && html.indexOf(allow) < html.indexOf(finish), lang)
    assert.ok(html.indexOf(fallback) > auth, lang)
    assert.ok(html.includes('<div class="addr">127.0.0.1:47615</div>'), lang)
    assert.match(html.slice(auth), /Demohunter.*(?:Level 60 Hunter|60 级猎人)/, lang)
  }
}

// Assistant logos and the display font.
for (const logo of ['workbuddy.svg', 'doubao.png', 'qwenwork.png', 'kimi.png']) assert.ok(zh.includes(`src="/logos/${logo}"`), logo)
for (const [html, count] of [[en, 2], [zh, 6]]) {
  assert.equal((html.match(/<label for="app-[a-z]+">(<svg class="logo-svg"|<img class="logo-img")/g) || []).length, count)
}
assert.equal((await handle(new Request('https://wowforeverlink.com/fonts/cinzel-decorative.woff2'), {display: new Uint8Array([1])})).headers.get('Content-Type'), 'font/woff2')

// Immutable helper selection ignores releases that are incomplete, mutable or disagree with the manifest.
{
  const proxy = (path, upstream, init) => handle(new Request(`https://wowforeverlink.com/download/${path}`, init), {upstream})
  const names = {'ForeverLinkSetup.exe': 'MZ', 'ForeverLinkSetup-macos': 'Mach-O', 'SHA256SUMS.txt': 'checksum', 'ForeverLink-plugin.zip': 'PK'}
  const manifest = {version: 1, tag: 'v1.2.3', assets: Object.fromEntries(Object.entries(names)
    .map(([name, body]) => [name, {size: body.length, sha256: 'a'.repeat(64)}]))}
  const good = {tag_name: manifest.tag, immutable: true, assets: [
    {name: 'helper-manifest.json', size: 500},
    ...Object.entries(manifest.assets).map(([name, meta]) => ({name, state: 'uploaded', size: meta.size, digest: 'sha256:' + meta.sha256})),
  ]}
  const calls = []
  let binaryFailure = false
  const upstream = async (url, options) => {
    calls.push(url)
    assert.equal(options.cf.cacheTtlByStatus['201-599'], -1)
    if (new URL(url).hostname === 'api.github.com') return Response.json([
      {tag_name: 'v1.2.5', immutable: true, assets: []},
      {...good, tag_name: 'v1.2.4', immutable: false}, good,
    ])
    assert.match(url, /\/download\/v1\.2\.3\//)
    if (url.endsWith('helper-manifest.json')) return Response.json(manifest)
    const body = names[url.split('/').at(-1)]
    return binaryFailure ? new Response(null, {status: 503}) : new Response(body, {headers: {'Content-Length': String(body.length)}})
  }
  const withReleaseCache = path => handle(new Request(`https://wowforeverlink.com${path}`), {upstream})
  assert.doesNotMatch(await (await withReleaseCache('/')).text(), /<li>v1\.2\.3<\/li>/)
  assert.equal(calls.length, 0, 'a cold homepage does not request release data')
  const latest = await proxy('latest', upstream)
  assert.equal(await latest.text(), 'v1.2.3\n')
  assert.equal(latest.headers.get('Cache-Control'), 'public, max-age=60')
  for (const path of ['/', '/zh']) assert.doesNotMatch(await (await withReleaseCache(path)).text(), /<li>v1\.2\.3<\/li>/)
  const windows = await proxy('windows', upstream)
  assert.equal(windows.headers.get('X-ForeverLink-Release'), 'v1.2.3')
  assert.equal(await windows.text(), 'MZ')
  const mac = await proxy('mac?tag=v1.2.3', upstream)
  assert.match(mac.headers.get('Cache-Control'), /immutable/)
  assert.equal(mac.headers.get('X-ForeverLink-SHA256'), 'a'.repeat(64))
  assert.equal(await mac.text(), 'Mach-O')
  assert.equal(await (await proxy('sha256sums?tag=v1.2.3', upstream)).text(), 'checksum')
  assert.equal(await (await proxy('mac?tag=v1.2.3', upstream, {method: 'HEAD'})).text(), '')
  const plugin = await proxy('plugin', upstream)
  assert.equal(plugin.headers.get('Content-Type'), 'application/zip')
  assert.equal(plugin.headers.get('Content-Disposition'), 'attachment; filename="ForeverLink-plugin.zip"')
  assert.equal(await plugin.text(), 'PK')
  assert.equal(calls.length, 7)
  assert.equal(await verifySiteDownloads(upstream), 'v1.2.3')
  assert.equal((await proxy('mac?tag=v1%2F..', upstream)).status, 400)
  binaryFailure = true
  await assert.rejects(verifySiteDownloads(upstream), /complete immutable helper release/)
  for (const path of ['mac', 'windows']) {
    const response = await proxy(path, upstream)
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.match(await response.text(), /Verified download unavailable.*\n已验证的下载暂不可用/)
  }
  assert.equal((await proxy('windows', async () => new Response(null, {status: 503}))).status, 503)

  // A release without the plugin, or with a plugin entry that disagrees with GitHub, still serves the helpers,
  // and the plugin comes from the newest release whose entry checks out.
  const releaseFor = (tag, plugin) => {
    const assets = Object.fromEntries(Object.entries(manifest.assets).filter(([name]) => plugin || name !== 'ForeverLink-plugin.zip'))
    return {doc: {...manifest, tag, assets}, release: {tag_name: tag, immutable: true, assets: [{name: 'helper-manifest.json', size: 500},
      ...Object.entries(assets).map(([name, meta]) => ({name, state: 'uploaded', size: meta.size,
        digest: 'sha256:' + (plugin === 'bad' && name === 'ForeverLink-plugin.zip' ? 'b' : 'a').repeat(64)}))]}}
  }
  for (const [newest, older, pluginTag] of [[false, true, 'v1.2.3'], ['bad', true, 'v1.2.3'], [false, false, null]]) {
    const releases = [releaseFor('v1.2.4', newest), releaseFor('v1.2.3', older)]
    const mixed = async url => {
      if (new URL(url).hostname === 'api.github.com') return Response.json(releases.map(r => r.release))
      const [tag, file] = url.split('/').slice(-2)
      if (file === 'helper-manifest.json') return Response.json(releases.find(r => r.doc.tag === tag).doc)
      return new Response(names[file], {headers: {'Content-Length': String(names[file].length)}})
    }
    assert.equal((await proxy('windows', mixed)).headers.get('X-ForeverLink-Release'), 'v1.2.4')
    const zip = await proxy('plugin', mixed)
    assert.equal(zip.status, pluginTag ? 200 : 503)
    assert.equal(zip.headers.get('X-ForeverLink-Release'), pluginTag)
    if (pluginTag) assert.equal(await verifySiteDownloads(mixed), 'v1.2.4')
    else await assert.rejects(verifySiteDownloads(mixed), /ForeverLink-plugin\.zip/)
  }
}

for (const url of ['https://www.wowforeverlink.com/', 'https://wowforeverlink.com/go', 'https://wowforeverlink.com/support']) {
  const response = await handle(new Request(url, {headers: {'Accept-Language': 'zh-CN'}}))
  assert.ok(response.headers.has('Strict-Transport-Security'))
}

// The Terminal installer verifies the binary before making it executable.
{
  const response = await get('/mac')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('Content-Type'), /^text\/(plain|x-shellscript)/)
  const script = await response.text()
  assert.ok(script.startsWith('#!/bin/bash\n'))
  assert.match(script, /set -euo pipefail/)
  assert.match(script, /SHA256SUMS\.txt/)
  assert.match(script, /shasum -a 256/)
  assert.match(script, /exec 3<\/dev\/tty/)
  assert.equal(await (await get('/mac', {method: 'HEAD'})).text(), '')

  if (process.platform !== 'win32') {
    const fixture = mkdtempSync(join(tmpdir(), 'flk-mac-route-'))
    const payload = '#!/bin/bash\nprintf "Synthetic helper ran with %s\\n" "$1"\n[[ ! -t 0 ]] && ! read -r input\n'
    const checksum = createHash('sha256').update(payload).digest('hex')
    const harness = `
defaults() { printf '(\\n    "%s",\\n    "en-US"\\n)\\n' "$TEST_LANGUAGE"; }
mktemp() { command mkdir "$TEST_TMP/download" && printf '%s\\n' "$TEST_TMP/download"; }
curl() {
  local url="\${!#}" output="\${@: -2:1}" asset
  printf '%s\\n' "$url" >> "$TEST_TMP/requests"
  case "$url" in
    https://wowforeverlink.com/download/latest)
      [[ "$TEST_FAILURE" != latest ]] || return 22
      printf 'v1.2.3\\n'
      return ;;
    https://github.com/*/releases/latest)
      printf '%s\\n' "\${url%/latest}/tag/v1.2.3"
      return ;;
    https://wowforeverlink.com/download/sha256sums?tag=v1.2.3|https://github.com/*/releases/download/v1.2.3/SHA256SUMS.txt) asset=sha256sums ;;
    https://wowforeverlink.com/download/mac?tag=v1.2.3|https://github.com/*/releases/download/v1.2.3/ForeverLinkSetup-macos) asset=mac ;;
    *) exit 90 ;;
  esac
  if [[ "$url" == https://wowforeverlink.com/* && "$asset" == "$TEST_FAILURE" ]]; then return 22; fi
  if [[ "$asset" == mac ]]; then
    printf '%s' "$TEST_PAYLOAD" > "$output"
  else
    printf '%s  ForeverLinkSetup-macos\\n' "$TEST_SUM" > "$output"
  fi
}
: > "$TEST_TMP/requests"
# Linux hands Node child stdin over a socket, which /dev/stdin cannot open.
eval "$(cat)"
`
    const run = (input, sum, language, failure = '') => spawnSync('bash', ['-c', harness, 'bash', '--dry-run'], {
      input, detached: true, encoding: 'utf8',
      env: {...process.env, TEST_TMP: fixture, TEST_PAYLOAD: payload, TEST_SUM: sum, TEST_LANGUAGE: language, TEST_FAILURE: failure},
    })
    const requests = async () => (await readFile(join(fixture, 'requests'), 'utf8')).trim().split('\n')
    const site = 'https://wowforeverlink.com/download'
    const releases = 'https://github.com/hubeiqiao/foreverlink/releases'
    const siteRequests = [`${site}/latest`, `${site}/sha256sums?tag=v1.2.3`, `${site}/mac?tag=v1.2.3`]
    try {
      const good = run(script, checksum, 'en-US')
      assert.equal(good.status, 0, good.stderr)
      assert.match(good.stdout, /Synthetic helper ran with --dry-run/)
      assert.deepEqual(await requests(), siteRequests)
      assert.ok(!existsSync(join(fixture, 'download')))

      for (const [failure, after, fallback] of [
        ['sha256sums', 1, `${releases}/download/v1.2.3/SHA256SUMS.txt`],
        ['mac', 2, `${releases}/download/v1.2.3/ForeverLinkSetup-macos`],
      ]) {
        const retry = run(script, checksum, 'en-US', failure)
        assert.equal(retry.status, 0, retry.stderr)
        const expected = [...siteRequests]
        expected.splice(after + 1, 0, fallback)
        assert.deepEqual(await requests(), expected)
      }

      const noManifest = run(script, checksum, 'en-US', 'latest')
      assert.equal(noManifest.status, 1)
      assert.deepEqual(await requests(), [siteRequests[0]])

      const mismatch = run(script, '0'.repeat(64), 'zh-Hans-CN')
      assert.equal(mismatch.status, 1, mismatch.stderr)
      assert.match(mismatch.stderr, /SHA-256 校验失败/)
      assert.doesNotMatch(mismatch.stdout, /Synthetic helper ran/)
      assert.deepEqual(await requests(), siteRequests)
      assert.ok(!existsSync(join(fixture, 'download')))

      const truncated = run(script.slice(0, script.lastIndexOf('}')), checksum, 'en-US')
      assert.notEqual(truncated.status, 0)
      assert.match(truncated.stderr, /unexpected end of file/)
      assert.equal(truncated.stdout, '')
      assert.ok(!existsSync(join(fixture, 'download')))
    } finally {
      rmSync(fixture, {recursive: true, force: true})
    }
  }
}

await checkSetupInChrome()
console.log('site ok')
