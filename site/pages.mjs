// Pages for wowforeverlink.com. Content is author-written HTML; nothing here comes from a request.
import {LISTINGS, dataTitle, dataDescription, dataBody, versions} from './data.mjs'
import {css} from './style.mjs'
import {donate, donateBody} from './donate.mjs'
import {player, playerScript} from './player.mjs'
import {answerBody, answerLinks, answerPages, answerPath} from './answers.mjs'
import {CHATGPT_LISTING, appRequirement, askBlock, auctionQuestion, block, chatgptSetup, claudeFallback, claudeSteps, connectFlow, copyValue, disclosure, guideBody, guideCopy, macCommand, otherAssistants, setupWindow, saveScene, remoteAssistantSteps, uses, usesList, voiceSteps, pictureSrc} from './guide.mjs'

export const SITE = 'https://wowforeverlink.com'
export const CLOUD = 'https://mcp.wowforeverlink.com'
export const MCP_URL = CLOUD + '/mcp'
export const DOWNLOAD_START = {windows: '/download/windows/start', mac: '/download/mac/start'}
// Game icons come from Wowhead's icon CDN, as in the README diagrams; they are not stored in this repository.
export const ICON_CDN = 'https://wow.zamimg.com'
const ICON = CLOUD + '/icon.png'
const REPO = 'https://github.com/hubeiqiao/foreverlink'
const issueLink = `<a href="${REPO}/issues">GitHub</a>`
const feedback = {
  en: `Questions or bugs? <a href="mailto:support@wowforeverlink.com">Email support@wowforeverlink.com</a> or open an issue on ${issueLink}. Leave out character names and pairing codes.`,
  zh: `有问题欢迎反馈：<a href="mailto:support@wowforeverlink.com">发邮件到 support@wowforeverlink.com</a>，或在 ${issueLink} 提 issue。请勿附上角色名或配对码。`,
}
const CF = 'https://www.curseforge.com/wow/addons/'
// Addon sites: each logo is that site's own mark, stored in site/public/guide (never hotlinked).
const ADDON = LISTINGS
const addonSites = [['curseforge', 'CurseForge'], ['wago', 'Wago'], ['wowinterface', 'WoWInterface']]
export const APPS = {
  chatgpt: CHATGPT_LISTING,
  claude: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=ForeverLink&connectorUrl=${encodeURIComponent(MCP_URL)}`,
  gemini: 'https://gemini.google.com/',
  grok: 'https://grok.com/connectors',
  perplexity: 'https://www.perplexity.ai/',
  lechat: 'https://chat.mistral.ai/',
  workbuddy: 'https://www.workbuddy.cn/',
  doubao: 'https://www.doubao.com/download/desktop', qwen: 'https://qwenwork.cn/', kimi: 'https://www.kimi.com/products/download',
}
const appHref = id => APPS[id].replaceAll('&', '&amp;')
// Assistant logos, as on joespeaking.com/mcp: ChatGPT and Claude inline (they follow the text color), the rest from site/public/logos.
const svgLogo = (d, color) => `<svg class="logo-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"${color ? ` style="color:${color}"` : ''}><path fill="currentColor" d="${d}"/></svg>`
const LOGOS = {
  chatgpt: svgLogo('M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z'),
  claude: svgLogo('m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z', '#d97757'),
  // Simplified marks drawn for this site, inline so the CSP needs no new image hosts.
  gemini: svgLogo('M12 1.5c.5 5.6 4.9 10 10.5 10.5-5.6.5-10 4.9-10.5 10.5-.5-5.6-4.9-10-10.5-10.5C7.1 11.5 11.5 7.1 12 1.5Z', '#7ea4f6'),
  grok: '<svg class="logo-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M17.7 7.6A7 7 0 1 0 16.2 17.7M4.5 19.5 19.5 4.5"/></svg>',
  perplexity: '<svg class="logo-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#22b8cd" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M5 3.5l7 5.5 7-5.5V9H5V3.5ZM5 9v7.5l7-7.5 7 7.5V9M8 13v8l4-4 4 4v-8"/></svg>',
  lechat: '<svg class="logo-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#ffd800" d="M3 3h4v3.6H3zM17 3h4v3.6h-4z"/><path fill="#ffaf00" d="M3 6.6h7.5v3.6H3zM13.5 6.6H21v3.6h-7.5z"/><path fill="#ff8205" d="M3 10.2h18v3.6H3z"/><path fill="#fa500f" d="M3 13.8h4v3.6H3zM10 13.8h4v3.6h-4zM17 13.8h4v3.6h-4z"/><path fill="#e10500" d="M1 17.4h8v3.6H1zM15 17.4h8v3.6h-8z"/></svg>',
  workbuddy: '<img class="logo-img" loading="lazy" src="/logos/workbuddy.svg" alt="" width="20" height="20">',
  doubao: '<img class="logo-img" loading="lazy" src="/logos/doubao.png" alt="" width="20" height="20">',
  qwen: '<img class="logo-img" loading="lazy" src="/logos/qwenwork.png" alt="" width="20" height="20">',
  kimi: '<img class="logo-img" loading="lazy" src="/logos/kimi.png" alt="" width="20" height="20">',
}
const tile = name =>
  `<i class="tile"><span><img src="${ICON_CDN}/images/wow/icons/large/${name}.jpg" alt="" width="56" height="56" loading="lazy"></span></i>`
const workbuddyConfig = `{"mcpServers": {"foreverlink": {"type": "http", "url": "${MCP_URL}"}}}`
const kimiMessage = `把远程 MCP 服务器 ${MCP_URL} 做成个人插件。id 用 foreverlink，显示名称用 ForeverLink。服务器使用标准 MCP OAuth 登录，不要设置 token 或 header。验证通过后，把它注册到我的个人插件市场。`
const copyScript = `
function copySelection(value) {
  const selection = window.getSelection()
  const previous = Array.from({length: selection.rangeCount}, (_, i) => selection.getRangeAt(i))
  const range = document.createRange()
  range.selectNodeContents(value)
  selection.removeAllRanges()
  selection.addRange(range)
  try {
    if (!document.execCommand('copy')) return false
  } catch {
    return false
  }
  // Restore the previous selection only on success. Otherwise leave the value ready for manual copy.
  selection.removeAllRanges()
  previous.forEach(range => selection.addRange(range))
  return true
}

for (const button of document.querySelectorAll('.copy-button')) {
  const value = button.previousElementSibling
  const label = button.firstElementChild
  const idle = label.textContent
  let reset
  button.addEventListener('click', async () => {
    let copied = true
    try {
      await navigator.clipboard.writeText(value.textContent)
    } catch {
      copied = copySelection(value)
    }
    label.textContent = copied ? button.dataset.copied : document.documentElement.lang.startsWith('zh') ? '已选中' : 'Selected'
    clearTimeout(reset)
    reset = setTimeout(() => { label.textContent = idle }, 1500)
  })
  button.hidden = false
}
`

const setupScript = `
// A link to one AI app, such as the desktop app's home page has, must also select it in the assistant picker.
function selectApp() {
  const app = /^#app-[a-z]+$/.test(location.hash) && document.getElementById(location.hash.slice(1))
  if (app) app.checked = true
  const others = document.querySelector('.other-apps')
  if (app && others && app.id !== 'app-chatgpt') others.open = true
}
selectApp()
window.addEventListener('hashchange', selectApp)
// The guide's picker sits below the steps, so bring the chosen app's steps into view.
document.querySelector('.other-apps')?.addEventListener('click', event => {
  if (event.target.closest('label')) document.querySelector('.connect-flow .panels').scrollIntoView({behavior: 'instant'})
})
for (const link of document.querySelectorAll('a[href^="#app-"]')) link.addEventListener('click', () => {
  const app = document.getElementById(link.hash.slice(1))
  if (app) app.checked = true
})

const platform = navigator.userAgentData?.platform || navigator.platform
const mobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
const os = mobile ? null : /^win/i.test(platform) ? 'windows'
  : /^mac/i.test(platform) && navigator.maxTouchPoints < 2 ? 'mac' : null
`

const platformScript = setupScript + playerScript + `
const actions = document.querySelector('.hero-actions')
const primary = actions.querySelector('.download-primary')
const alternatives = [...actions.querySelectorAll('[data-download-os]')]

function selectOS(os) {
  primary.href = alternatives.find(link => link.dataset.downloadOs === os).href
  primary.replaceChildren(actions.querySelector('template[data-os="' + os + '"]').content.cloneNode(true))
  for (const link of alternatives) link.hidden = link.dataset.downloadOs === os
  actions.querySelector('.download-links').hidden = false
  actions.querySelector('.download-note').hidden = true
}

if (os) selectOS(os)
const hosting = document.querySelector('#hosting details')
function openHosting() {
  if (location.hash === '#hosting') hosting.open = true
}
openHosting()
window.addEventListener('hashchange', openHosting)
`

const guidePlatformScript = setupScript + `
if (os === 'mac' && !new URLSearchParams(location.search).has('os')) document.getElementById('os-mac').checked = true
` + playerScript

export function scriptsFor(path) {
  if (path === '/download/mac/script' || path === '/zh/download/mac/script') return [copyScript]
  if (answerPages.some(({slug}) => path === slug || path === '/zh' + slug)) return [copyScript]
  if (path === '/' || path === '/zh') return [copyScript, platformScript]
  if (path === '/guide' || path === '/zh/guide') return [copyScript, guidePlatformScript]
  return []
}

const englishAppNames = {chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', grok: 'Grok', perplexity: 'Perplexity', lechat: 'Le Chat by Mistral'}
const englishAppIds = Object.keys(englishAppNames)
const setupIds = {en: englishAppIds, zh: ['chatgpt', 'doubao', 'qwen', 'kimi', 'claude', 'gemini', 'grok', 'perplexity', 'lechat', 'workbuddy']}

const en = {
  lang: 'en', path: '/', other: {path: '/zh', label: '中文', lang: 'zh-CN'},
  title: 'ForeverLink: ChatGPT plugin and AI addon for WoW Forever',
  description: 'ForeverLink lets ChatGPT, Claude and other AI apps read your WoW Forever character to plan gold, review boss fights and prep for raids. Free, open source, read-only.',
  definition: 'ForeverLink is a free, open-source WoW Forever addon and desktop app. It gives ChatGPT, Claude and other AI apps read-only access to your character’s gear, bags, gold, quests and professions.',
  nav: [['/guide#addon', 'Get the addon'], ['/guide', 'Guide'], ['#hosting', 'Self-host'], ['#faq', 'FAQ']],
  navCta: 'Connect',
  guideLink: ['/guide', 'Follow the picture guide'],
  h1: '<span>Play WoW Forever.</span> <em>Ask ChatGPT.</em>',
  lead: 'ForeverLink passes your character’s data to ChatGPT, so its answers fit your gear, bags and quests.',
  journey: ['Install the desktop app', 'Log in to the game', 'Connect ChatGPT', 'Ask about your character'],
  download: {
    guide: 'Setup guide', windows: 'Download for Windows', mac: 'Install on Mac',
    alternate: {windows: 'On Windows?', mac: 'On a Mac?'},
    note: 'Open wowforeverlink.com on the computer you play on.',
    title: {windows: 'ForeverLink desktop app for Windows', mac: 'ForeverLink desktop app for Mac'},
    pageTitle: {windows: 'ForeverLink for Windows: download ForeverLinkSetup.exe', mac: 'ForeverLink for Mac: download the desktop app'},
    pageDescription: {
      windows: 'Download ForeverLinkSetup.exe, the free ForeverLink desktop app for Windows that lets ChatGPT and Claude read your WoW Forever character.',
      mac: 'Get the free ForeverLink desktop app for the Mac you play WoW Forever on and connect your character to ChatGPT or another AI app.',
    },
    why: 'ForeverLink passes your character’s data to ChatGPT, so its answers fit your gear, bags and quests. WoW addons can’t go online, so you need this app on the computer you play on.',
    phone: 'Open <strong>wowforeverlink.com</strong> on the computer you play on.',
    hosting: link => `ForeverLink is open source, and you can <a href="${link}">host it yourself</a>.`,
    paste: 'Open Terminal: press <strong>Command+Space</strong>, type <strong>Terminal</strong>, press <strong>Return</strong>. Paste this command and press Return.',
    open: 'Open <strong>ForeverLinkSetup.exe</strong> from your downloads.',
    setup: 'Click <strong>Agree and install</strong>. If you already have ForeverLink, click <strong>Update</strong>. Wait until it says <strong>ForeverLink is ready</strong>.',
    smartScreen: 'If Windows shows “Windows protected your PC,” choose <strong>More info</strong> → <strong>Run anyway</strong>.',
    signing: `The Windows installer is not digitally signed, so Windows may show a warning. Microsoft Defender removes the app on some computers. We have asked Microsoft to review it. If ForeverLink disappears or your data stops updating, open <strong>Windows Security → Virus &amp; threat protection → Protection history</strong> and send the name shown there to <a href="mailto:support@wowforeverlink.com">support@wowforeverlink.com</a>. Keep your protection on. GitHub builds the installer from the <a href="${REPO}">public source code</a>. <a href="${REPO}/blob/main/docs/WINDOWS.md#verify-the-download-optional">How to check your download</a>`,
    addonOnly: `<strong>You can also ask without the desktop app.</strong> Install the addon from <a href="${ADDON.curseforge}">CurseForge</a> and log in to your character. Press <strong>Enter</strong>, type <code>/flk copy</code> and press <strong>Enter</strong> again. Press <strong>Ctrl+C</strong>, then paste the text into ChatGPT with your question.`,
    smartScreenAlt: 'Windows SmartScreen shows the More info and Run anyway controls.',
    restart: 'If WoW was open during setup, quit it completely and reopen it. Log in to your character, then click <strong>App installed: read my character</strong> in the ForeverLink guide. No guide? Press <strong>Enter</strong>, type <code>/reload</code> and press <strong>Enter</strong> again.',
    next: 'The game reloads for a few seconds. Then click <strong>Open ForeverLink</strong> and connect ChatGPT.',
    expiry: 'Connect within 7 days. After that, an account that no AI app has connected to is deleted, and you would need to set it up again.',
    choose: 'Connect ChatGPT', retry: 'Download didn’t start? Try again',
  },
  appNames: englishAppNames,
  answers: [
    ...uses.en,
    ['inv_misc_coin_01', 'Gold', 'Where did I earn the most gold per hour this week?'],
    ['inv_scroll_03', 'Quests and attunements', 'Which quests can I turn in now, and what’s next?'],
    ['inv_misc_head_dragon_01', 'Raid readiness', 'Am I ready for Onyxia’s Lair tonight?'],
    ['inv_misc_pocketwatch_01', 'Lifetime totals', 'How many times have I killed General Drakkisath?'],
    ['ability_mount_ridinghorse', 'Leveling', 'How much XP do I gain per hour, and how long until my next level?'],
  ],
  usesTitle: 'What to <em>ask first</em>',
  addonLink: 'Download the addon', pluginLink: 'ChatGPT plugin', armoryLink: 'No install? Use the Armory',
  // Excerpts of ChatGPT's own answers in docs/EXAMPLES.md, shortened only. Never write one here that is not there.
  real: {
    title: 'Real <em>answers</em>', more: 'More real conversations',
    chats: [
      ['Where did I earn the most gold per hour this week?', 'Eastern Plaguelands was your most profitable farming location.',
        ['Location', 'AH value/h'], [['Eastern Plaguelands', '26.57g'], ['Scholomance', '16.21g'], ['Western Plaguelands', '13.09g'], ['Blackrock Spire', '2.03g']],
        'Arcane Crystals are carrying your farming profitability.'],
      ['Am I ready for Onyxia’s Lair?', 'Eligible to enter. Combat preparation still needs work.',
        ['Requirement', 'Status'], [['Drakefire Amulet', 'Ready'], ['Fire resistance: 0', 'Fix'], ['Fire Protection Potions: 0', 'Buy'], ['2,022 Jagged Arrow', 'Upgrade']],
        'Missing enchants: cloak, boots, chest, necklace, head.'],
      ['Which quests can I turn in right now?', 'You have 36 active quests, four ready to turn in.',
        ['Quest', 'Where'], [['Good Luck Charm', 'Western Plaguelands 38.4, 54.0'], ['A Plague Upon Thee', 'Western Plaguelands 48.3, 32.0'], ['Find Ranshalla', 'Winterspring 63.1, 59.5'], ['The Morrow Stone', 'Feralas 31.8, 45.5']],
        'Priority 1: Scholomance. You’re already there.'],
    ],
  },
  voice: {
    title: '<span>Play with</span> <em>ChatGPT Voice</em>',
    line: 'Ask out loud while you play. ChatGPT Voice checks your real gold and works out how many hours of Maraudon still stand between you and the epic mount.',
  },
  data: {
    title: 'What your AI <em>can read</em>',
    line: 'Changes in game reach your AI in seconds.',
    own: 'With ForeverLink alone',
    groups: [
      ['1–3 seconds', [
        ['inv_chest_plate04', 'Gear, stats and durability'], ['inv_misc_bag_08', 'Gold, bags and each item’s slot'],
        ['inv_scroll_03', 'Quests and reputation'], ['spell_holy_rune', 'Talents and buffs'],
        ['ability_hunter_beastcall', 'Action bars, spells and pet'], ['inv_box_01', 'Loot'],
      ]],
      ['When you open it', [
        ['trade_engraving', 'Profession recipes'], ['inv_misc_lockbox_1', 'Bank'],
        ['inv_letter_15', 'Mailbox'], ['inv_misc_coin_01', 'Your auctions and bids'],
      ]],
      ['After the fight', [['inv_sword_04', 'Boss fights: damage and deaths']]],
      ['At login and as you play', [
        ['inv_misc_pocketwatch_01', 'Lifetime kills, deaths and gold'], ['inv_misc_note_06', 'Completed quests'],
        ['ability_mount_ridinghorse', 'Mounts, pets, toys and titles'], ['inv_misc_coin_03', 'XP and gold per hour'],
      ]],
    ],
    more: 'Optional addons add more',
    moreWhen: 'Mostly after /reload',
    addons: [
      ['inv_misc_book_09', 'Questie', 'questie', 'Quest chains and quest givers'],
      ['inv_misc_coin_02', 'Auctionator', 'auctionator', 'Auction prices and history'],
      ['inv_misc_note_01', 'Journalator', 'journalator', 'Income and spending'],
      ['inv_misc_bag_10', 'Bagnon', 'bagnon', 'Last saved gear, bags and bank'],
      ['inv_misc_key_03', 'Attune', 'attune', 'Attunement progress'],
      ['inv_misc_book_11', 'DungeonsForever', 'dungeonsforever', 'Gear ranks, recipes, reputation'],
      ['inv_misc_map_01', 'RestedXP Guides', 'restedxp-guide', 'Your current guide step'],
    ],
  },
  connectTitle: 'Choose <em>your app</em>',
  armory: ['No install? Use the Armory', [
    'Add ForeverLink to your AI <a href="#connect">as above</a>.',
    'On the ForeverLink page that opens, choose <strong>No addon? Use your Armory character</strong>.',
    'Find your character by name and surname, then <strong>Allow read access</strong>. Ask “Which of my gear has no enchant?”',
    'You get gear, talents, stats and professions, updated after you log out. Bags, gold and quests need the desktop app. US and EU characters only.',
  ]],
  urlLabel: 'Server URL',
  open: name => `Open ${name}`,
  fallback: {
    claude: claudeFallback('en', MCP_URL),
  },
  apps: {
    chatgpt: chatgptSetup.en.steps,
    claude: claudeSteps('en'),
    ...remoteAssistantSteps.en,
  },
  hosting: {
    title: 'Self-host <em>or run locally</em>',
    line: 'Prefer not to use ForeverLink Cloud? Keep your data in your own Cloudflare account or on your computer.',
    self: 'Your own Cloudflare', selfLine: 'Workers Free works.', selfAction: 'Self-hosting in the README',
    local: 'Local only', localLine: 'For Claude Desktop, Claude Code, Codex or Cursor.', localAction: 'Local setup in the README',
  },
  footerNav: [['/data', dataTitle[0]], [`${CLOUD}/privacy`, 'Privacy'], [`${REPO}/blob/main/docs/ADDON-GUIDE.md`, 'Addon guide'], [`${CLOUD}/terms`, 'Terms'], [`${CLOUD}/support`, 'Support'], [`${REPO}/blob/main/docs/CODE-SIGNING.md`, 'Code signing policy'], [REPO, 'GitHub'], ['/donate', 'Donate']],
  footer: 'Unofficial fan project by Just Joe Technologies Inc., not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft names, icons and images belong to Blizzard Entertainment.',
  faqTitle: 'Questions',
  faq: [
    ['What is ForeverLink?', 'ForeverLink connects WoW Forever to AI apps. Ask ChatGPT, Claude, Gemini, Grok or another AI about your character, and it answers from your real gear, bags, gold, quests, professions, auctions and raid readiness. An in-game addon records your own character, and the ForeverLink desktop app on your Windows PC or Mac passes it on. Your AI can only read it, never change it. The connection uses MCP, an open standard for AI apps.'],
    ['Why do I need the ForeverLink desktop app?', 'ForeverLink passes your character’s data to ChatGPT, so its answers fit your gear, bags and quests. WoW addons can’t go online, so you need this app on the computer you play on. The game writes what the addon records to files on your computer. The desktop app reads those files, keeps only what your AI needs and passes it on. WeakAuras Companion and the Warcraft Logs uploader exist for the same reason. The code is open source, and you can <a href="#hosting">host all of it yourself</a>: in your own Cloudflare account, where the free plan is enough, or only on your computer. Don’t want the app? With the addon alone, type <code>/flk copy</code> in game, read the text and paste it into your AI yourself. Or your AI can use the <a href="https://worldofwarcraft.blizzard.com/en-us/forever/us/armory" rel="noopener">official Armory</a>, which shows gear, talents and professions but not bags, gold or quests.'],
    ['What can I see in the desktop app?', 'Your characters, when each kind of data last reached ForeverLink Cloud, which AI apps are connected, useful addons and help. Double-click ForeverLink on your desktop to open it. It comes in English and Chinese.'],
    ['Is it safe? Does it read game memory?', 'ForeverLink only reads. It never changes your character, reads game memory, presses keys, trades or posts auctions. The open-source ForeverLink desktop app works from files the game itself writes to disk: its log and the addon’s saved data (SavedVariables). Your AI gets nine read-only tools and one feedback tool. The only other players it keeps are your own group in boss fights outside China, for 14 days, never public. Every release publishes <a href="https://github.com/hubeiqiao/foreverlink/releases/latest">SHA-256 checksums and GitHub build provenance</a>, and Windows can show a warning because the installer is not digitally signed. <a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/CODE-SIGNING.md">Code signing policy</a> · <a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/WINDOWS.md">Windows details</a> · <a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/MACOS.md">Mac details</a>, including how to verify and uninstall.'],
    ['Does it know what I did before installing it?', 'Yes, for what the game’s own Statistics tab counts: boss kills, deaths, gold, quests, travel, professions, reputation and PvP. The game keeps these totals for your character, so installing late or changing computers makes no difference. Ask “How many times have I killed General Drakkisath?”, “How often have I died, and from what?” or “How much gold have I earned in total?” The tab usually counts only one or two bosses per dungeon. Completed quests count too.'],
    ['Can it tell me how fast I level and where my gold comes from?', 'Yes. The addon adds up your time, XP and gold by hour and place, and notes what each creature drops. Ask “How long until my next level?”, “Where did my gold come from this week?” or “What has this creature dropped for me?” These records start when you install addon 0.4.67 or newer, so play a little first. Already have ForeverLink? Update only the addon. The desktop app needs no update.'],
    ['Does it read my chats?', `No. ForeverLink never receives your conversation, only the requests your AI sends it: for example “read the gear”, or an item name to look up. If something doesn’t work, your AI can send us a short problem report, which should leave out names and chat text. The app you chat in handles the conversation itself under its own privacy policy. <a href="${CLOUD}/privacy">Privacy policy</a>.`],
    ['Where is my data stored?', `On ForeverLink Cloud, which runs on Cloudflare. It keeps your latest snapshot and your activity history: play time, XP, gold, loot and wipes. Both stay while your account is active and are deleted 90 days after your last upload. The prices of each full auction scan are kept for seven days. You can also <a href="#hosting">self-host</a> or run everything on your computer. <a href="${CLOUD}/privacy">Privacy policy</a>.`],
    ['Can it get my account banned?', `The addon uses only the standard WoW addon API, like any addon on <a href="${ADDON.curseforge}">CurseForge</a>. The ForeverLink desktop app reads files on your computer: what the game saves, and data from your installed addons. It doesn’t read game memory, inject code, press keys or play for you. You install it yourself and approve each AI you connect. In China it keeps your own character’s data, not your group’s. All the code is <a href="${REPO}">public on GitHub</a> under the MIT license, so anyone can check what it reads and sends, and you can <a href="#hosting">host it yourself</a>. ForeverLink is unofficial, and Blizzard decides how its rules apply. The operator in China does penalize accounts for using some third-party apps that send game data, as ForeverLink does.`],
    ['How do I update ForeverLink?', 'Quit WoW, open ForeverLink on your desktop and click Update when it shows a new version. It never updates without your click. <a href="/data#updates">Other ways to update</a>'],
    ['Does it work with Claude?', 'Yes. Upload the ForeverLink plugin in Claude, and <a href="/guide#app-claude">the guide</a> shows each click. You can also add the server URL as a custom connector. It also works with ChatGPT, Gemini, Grok, Perplexity and Le Chat.'],
    ['I already added ForeverLink to ChatGPT myself. Do I need to change anything?', 'No. It keeps working. The version on the ChatGPT plugin page also comes with skills for selling, upgrades, fight reviews and raid preparation, which a custom server doesn’t have. To switch, connect there first and check that it answers. Then delete the old one, so ChatGPT doesn’t show two ForeverLinks.'],
    ['Is ForeverLink free?', 'Yes. ForeverLink Cloud is free and the code is MIT licensed.'],
    ['Is ForeverLink official?', 'No. It is an unofficial fan project by Just Joe Technologies Inc., not affiliated with or endorsed by Blizzard Entertainment.'],
  ],
}

const zh = {
  lang: 'zh-CN', path: '/zh', other: {path: '/', label: 'EN', lang: 'en'},
  title: 'ForeverLink：《魔兽世界：无限》AI 插件，让 ChatGPT、豆包读懂你的角色',
  description: 'ForeverLink 是免费开源的《魔兽世界：无限》插件和客户端，让 ChatGPT、豆包、Kimi 工作、Claude 根据你的角色数据分析该卖什么、复盘首领战、准备团本。只读，近实时。',
  definition: 'ForeverLink 是免费开源的《魔兽世界：无限》插件和桌面客户端，让 ChatGPT、豆包、Claude 等 AI 应用只读访问你角色的装备、背包、金币、任务和专业技能。',
  nav: [['/zh/guide#addon', '下载插件'], ['/zh/guide', '教程'], ['#hosting', '自部署'], ['#faq', '问答']],
  navCta: '连接',
  guideLink: ['/zh/guide', '查看图文教程'],
  h1: '<span>边玩魔兽无限</span> <em>边问 ChatGPT</em>',
  lead: 'ForeverLink 把你的角色数据传给 ChatGPT，它就能按你的装备、背包和任务来回答。',
  journey: ['安装 ForeverLink 客户端', '登录游戏', '连接 ChatGPT', '问问你的角色'],
  download: {
    guide: '查看安装教程', guideLink: '安装教程', windows: '下载 Windows 版', mac: '在 Mac 上安装',
    alternate: {windows: '用 Windows？', mac: '用 Mac？'},
    note: '请在玩游戏的电脑上打开 wowforeverlink.com/zh。',
    title: {windows: 'ForeverLink 客户端 Windows 版', mac: 'ForeverLink 客户端 Mac 版'},
    pageTitle: {windows: 'ForeverLink Windows 版下载：ForeverLinkSetup.exe', mac: 'ForeverLink Mac 版：下载客户端'},
    pageDescription: {
      windows: '下载 ForeverLinkSetup.exe，免费的 ForeverLink 客户端 Windows 版，让 ChatGPT、豆包读取你的《魔兽世界：无限》角色。',
      mac: '在玩《魔兽世界：无限》的 Mac 上下载并安装免费的 ForeverLink 客户端，把你的角色连接到 ChatGPT、豆包或其他 AI 应用。',
    },
    why: 'ForeverLink 把你的角色数据传给 ChatGPT，它就能按你的装备、背包和任务来回答。魔兽插件自己不能上网，所以要在玩游戏的电脑上装客户端。',
    phone: '请在玩游戏的电脑上打开 <strong>wowforeverlink.com/zh</strong>。',
    hosting: link => `代码开源，也可以<a href="${link}">自己部署</a>。`,
    paste: '打开「终端」：按 <strong>Command+空格</strong>，输入「终端」并回车。粘贴这行命令，再按回车。',
    open: '在下载文件夹里打开 <strong>ForeverLinkSetup.exe</strong>。',
    setup: '点<strong>「同意并安装」</strong>，以前装过就点<strong>「更新」</strong>。等到显示<strong>「装好了」</strong>。',
    smartScreen: '如果出现蓝色的「Windows 已保护你的电脑」提示，点<strong>「更多信息」</strong> → <strong>「仍要运行」</strong>。',
    signing: `Windows 安装程序没有数字签名，所以 Windows 可能会弹出提醒。微软的 Defender 在部分电脑上会删除客户端，我们已经请微软复查。如果 ForeverLink 不见了，或者数据不再更新，请打开 <strong>Windows 安全中心 → 病毒和威胁防护 → 保护历史记录</strong>，把里面显示的名称发到 <a href="mailto:support@wowforeverlink.com">support@wowforeverlink.com</a>。请保持杀毒防护开启。安装程序由 GitHub 用<a href="${REPO}">公开的源代码</a>自动生成。<a href="${REPO}/blob/main/docs/WINDOWS.md#verify-the-download-optional">怎么核对下载的文件</a>`,
    addonOnly: `<strong>不装客户端也能问。</strong>在 <a href="${ADDON.curseforge}">CurseForge</a> 安装插件，登录角色。按<strong>回车</strong>，输入 <code>/flk copy</code>，再按<strong>回车</strong>。按 <strong>Ctrl+C</strong> 复制，粘贴到 ChatGPT，再写上你的问题。`,
    smartScreenAlt: 'Windows 安全提示中的「更多信息」和「仍要运行」按钮。',
    restart: '如果安装时游戏开着，先完全退出再重开。登录你的角色，在弹出的 ForeverLink 教程里点<strong>「客户端已装好，读取我的角色」</strong>。没弹出教程？按<strong>回车</strong>，输入 <code>/reload</code>，再按<strong>回车</strong>。',
    next: '游戏界面会重新加载几秒。然后点<strong>「打开 ForeverLink」</strong>，连接 ChatGPT。',
    expiry: '请在 7 天内连接。一直没有连接 AI 的账号，7 天后会自动删除，需要重新设置。',
    choose: '连接 ChatGPT', retry: '下载没开始？点此重试',
  },
  appNames: {chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', grok: 'Grok', perplexity: 'Perplexity', lechat: 'Le Chat by Mistral', workbuddy: 'WorkBuddy', doubao: '豆包', qwen: '千问办公', kimi: 'Kimi 工作'},
  answers: [
    ...uses.zh,
    ['inv_misc_coin_01', '金币', '这周在哪刷金每小时最多？'],
    ['inv_scroll_03', '任务和开门', '哪些任务现在能交，接下来做什么？'],
    ['inv_misc_head_dragon_01', '团本准备', '今晚打奥妮克希亚，我还差什么？'],
    ['inv_misc_pocketwatch_01', '累计统计', '我一共打过几次达基萨斯将军？'],
    ['ability_mount_ridinghorse', '升级', '我每小时能拿多少经验，到下一级还要多久？'],
  ],
  usesTitle: '装好先<em>问这些</em>',
  addonLink: '下载游戏插件', pluginLink: 'ChatGPT 插件', armoryLink: '不想装？用英雄榜',
  real: {
    title: 'ChatGPT <em>真实回答</em>', more: '更多真实对话',
    chats: [
      ['这周我在哪里刷金每小时最多？', '东瘟疫之地是你目前刷金效率最高的地图。',
        ['地图', '拍卖行估值'], [['东瘟疫之地', '25.29 G/h'], ['通灵学院', '15.79 G/h'], ['西瘟疫之地', '13.56 G/h'], ['黑石塔', '2.04 G/h']],
        '别把最近一次 100 G/h 当成常态。'],
      ['我准备好打奥妮克希亚的巢穴了吗？', '你已经满足黑龙团本的硬性入场条件，但战斗准备还没有完全做好。',
        ['检查项目', '你的状态'], [['黑龙门任务', '已完成'], ['龙火护符', '拥有 ×1'], ['火焰抗性', '0'], ['宠物状态', '未召唤']],
        '弹药：数量够，品质不够。'],
      ['现在有哪些任务可以交？', '现在可以交的 6 个任务，建议先交前四个。',
        ['任务', '坐标'], [['玛莱恩姑妈', '西瘟疫之地 49.2, 78.6'], ['好运护符', '西瘟疫之地 38.4, 54.0'], ['瘟疫与你', '西瘟疫之地 48.3, 32.0'], ['卡林叔叔', '东瘟疫之地 71.7, 50.0']],
        '今晚首选斯坦索姆。'],
    ],
  },
  voice: {
    title: '<span>用语音问</span> <em>ChatGPT</em>',
    line: '边玩边开口问，ChatGPT 看你的真实金币，算出今天还差多少、刷几个小时能拿到千金马。',
  },
  data: {
    title: 'AI <em>能读到什么</em>',
    line: '游戏里有变化，几秒后 AI 就能读到。',
    own: '只装 ForeverLink',
    groups: [
      ['1–3 秒更新', [
        ['inv_chest_plate04', '装备、属性和耐久'], ['inv_misc_bag_08', '金币、背包和物品在哪一格'],
        ['inv_scroll_03', '任务和声望'], ['spell_holy_rune', '天赋和增益'],
        ['ability_hunter_beastcall', '动作条、法术和宠物'], ['inv_box_01', '拾取'],
      ]],
      ['打开时更新', [
        ['trade_engraving', '专业配方'], ['inv_misc_lockbox_1', '银行'],
        ['inv_letter_15', '邮箱'], ['inv_misc_coin_01', '拍卖和出价'],
      ]],
      ['打完后更新', [['inv_sword_04', '首领战：伤害和死亡']]],
      ['登录时和游玩中更新', [
        ['inv_misc_pocketwatch_01', '累计击杀、死亡和金币'], ['inv_misc_note_06', '已完成的任务'],
        ['ability_mount_ridinghorse', '坐骑、宠物、玩具和头衔'], ['inv_misc_coin_03', '每小时经验、金币'],
      ]],
    ],
    more: '可选：加装其他插件',
    moreWhen: '大多在 /reload 后更新',
    addons: [
      ['inv_misc_book_09', 'Questie', 'questie', '任务链和任务给予者'],
      ['inv_misc_coin_02', 'Auctionator', 'auctionator', '拍卖行价格和历史'],
      ['inv_misc_note_01', 'Journalator', 'journalator', '每笔收入和支出'],
      ['inv_misc_bag_10', 'Bagnon', 'bagnon', '上次保存的装备、背包和银行'],
      ['inv_misc_key_03', 'Attune', 'attune', '开门任务进度'],
      ['inv_misc_book_11', 'DungeonsForever', 'dungeonsforever', '装备排名、配方、声望奖励'],
      ['inv_misc_map_01', 'RestedXP Guides', 'restedxp-guide', '任务指南的当前步骤'],
    ],
  },
  connectTitle: '选择你用的 <em>AI 应用</em>',
  armory: ['暂时不想装？用英雄榜', [
    '按<a href="#connect">上面的步骤</a>把 ForeverLink 加到 AI。',
    '在打开的 ForeverLink 页面选<strong>「没装插件？使用英雄榜角色」</strong>。',
    '输入名字和姓氏找到角色，再点<strong>「允许读取」</strong>。试着问「我哪几件装备没附魔？」',
    '能读到装备、天赋、属性和专业技能，下线后更新。背包、金币和任务要装客户端才能读。目前只支持美服和欧服角色。',
  ]],
  urlLabel: '服务器地址',
  open: name => /^\p{Script=Han}/u.test(name) ? `打开${name}` : `打开 ${name}`,
  fallback: {
    claude: claudeFallback('zh', MCP_URL),
  },
  apps: {
    chatgpt: chatgptSetup.zh.steps,
    claude: claudeSteps('zh'),
    ...remoteAssistantSteps.zh,
    workbuddy: [
      '「专家·技能·连接器」→「自定义连接器」→「添加 MCP」，粘贴后「保存」：' + copyValue('zh', 'json', workbuddyConfig, 'pre'),
      '点「信任」，再点「连接」。授权完成后，连接器会亮绿点。',
    ],
    doubao: [
      '「插件·技能·伙伴」→「添加」→「新建自定义连接器」。',
      `填写连接器名称，例如：<br>${copyValue('zh', 'name', 'ForeverLink')}<br>传输类型选 HTTP，粘贴服务器地址，再点「保存」。`,
      '点「去授权」，会打开 ForeverLink 页面。允许后，在「工作」模式里提问。',
    ],
    qwen: [
      '「扩展」→「连接器」→「添加」→「手动填写配置」。',
      `类型 Streamable HTTP，填写名称（例如 ${copyValue('zh', 'name', 'foreverlink')}），粘贴服务器地址，「添加」。`,
      '完成下方的授权步骤后，在「已安装 → 自定义」里打开连接器的开关。',
    ],
    kimi: [
      '在 Kimi 工作新建任务，输入 <code>/plugin</code>，选「创建插件」。',
      '发送：' + copyValue('zh', 'kimi', kimiMessage, 'pre'),
      '「插件」→「个人」→ ForeverLink →「安装」发起连接。授权后跳到 <code>127.0.0.1</code> 是正常的。',
    ],
  },
  hosting: {
    title: '自部署<em>或纯本地</em>',
    line: '不想用 ForeverLink Cloud？数据可以放在你自己的 Cloudflare 账号，或只留在本机。',
    self: '你自己的 Cloudflare', selfLine: 'Workers 免费版即可。', selfAction: '查看 README 自部署步骤',
    local: '纯本地', localLine: '适合 Claude Desktop、Claude Code、Codex 或 Cursor。', localAction: '查看本地配置和命令',
  },
  footerNav: [['/zh/data', dataTitle[1]], ['/zh/privacy', '隐私政策'], [`${REPO}/blob/main/docs/ADDON-GUIDE.zh-CN.md`, '插件指南'], ['/zh/terms', '服务条款'], ['/zh/support', '帮助'], [`${REPO}/blob/main/docs/CODE-SIGNING.md`, '代码签名政策'], [REPO, 'GitHub'], ['/zh/donate', '捐赠']],
  footer: 'Just Joe Technologies Inc. 的非官方玩家项目，与暴雪娱乐无关，也未获其认可。魔兽世界的名称、图标和画面归暴雪娱乐所有。',
  faqTitle: '常见问题',
  faq: [
    ['ForeverLink 是什么？', 'ForeverLink 把《魔兽世界：无限》和 AI 应用连起来。问 ChatGPT、豆包、Kimi 工作、Claude 等 AI，它就能按你真实的装备、背包、金币、任务、专业技能、拍卖行和团本准备来回答。游戏插件记录你自己的角色，电脑上的 ForeverLink 客户端负责转交。AI 只能读取，不能改动你的角色。连接用的是 AI 应用通用的 MCP 标准。'],
    ['为什么要装 ForeverLink 客户端？', 'ForeverLink 把你的角色数据传给 ChatGPT，它就能按你的装备、背包和任务来回答。魔兽插件自己不能上网，所以要在玩游戏的电脑上装客户端。插件记录的内容会由游戏写进你电脑上的文件，客户端读取这些文件，只挑出 AI 需要的部分交过去。WeakAuras Companion 也是因为这个才需要单独安装。代码全部开源，也可以<a href="#hosting">全部自己部署</a>：放在你自己的 Cloudflare 账号里（免费版就够），或者只在自己电脑上运行。不想装客户端的话，只装插件，在游戏里输入 <code>/flk copy</code>，看过内容后自己复制给 AI。也可以让 AI 看<a href="https://worldofwarcraft.blizzard.com/zh-cn/forever/us/armory" rel="noopener">官方英雄榜</a>，但只有装备、天赋和专业技能，没有背包、金币和任务。'],
    ['客户端里能看到什么？', '你的角色、每类数据上次传到云端的时间、连接了哪些 AI、推荐插件和帮助。双击桌面上的 ForeverLink 就能打开，有中文和英文。'],
    ['安全吗？会读取游戏内存吗？', 'ForeverLink 只读取，不操作。它不会改变你的角色，不读游戏内存，不模拟按键，不交易，也不上架拍卖。开源的 ForeverLink 客户端用的是游戏自己写到硬盘的文件：日志和插件存档（SavedVariables）。AI 能用的是 9 个只读工具和 1 个反馈工具。其他玩家的数据只有首领战里的队友（中国大陆除外），存 14 天，从不公开。每个版本都公布 <a href="https://github.com/hubeiqiao/foreverlink/releases/latest">SHA-256 校验值和 GitHub 构建来源证明</a>；Windows 安装程序没有数字签名，所以 Windows 可能会弹出提示。<a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/CODE-SIGNING.md">代码签名政策</a> · <a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/WINDOWS.md">Windows 说明</a> · <a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/MACOS.md">Mac 说明</a>，包括怎么校验和卸载。'],
    ['装插件之前的记录也能读到吗？', '游戏自带统计面板里有的都能读到：首领击杀、死亡、金币、任务、旅行、专业、声望和 PvP。这些累计数字是游戏给你的角色记的，所以晚装插件、换电脑都不影响。可以问「我一共打过几次达基萨斯将军？」「我死过多少次，哪种最多？」「我一共赚过多少金币？」。每个副本一般只统计一两个首领。已完成的任务也能读到。'],
    ['能算升级速度、看金币从哪来吗？', '能。插件会按小时和地点累计你的游玩时间、经验和金币，也会记下每种怪物掉过什么。可以问「我到下一级还要多久？」「这周的金币是从哪来的？」「这种怪给我掉过什么？」。这些记录从装上 0.4.67 或更高版本的插件开始，先玩一会儿再问。已经在用 ForeverLink 的话，只更新插件就行，客户端不用动。'],
    ['会看我和 AI 的聊天吗？', '不会。ForeverLink 收不到你们的对话，只收到 AI 发来的查询，比如「读取装备」，或要查的物品名。遇到问题时，AI 可以给我们发一条简短的问题反馈，其中不应包含名字和聊天内容。聊天本身由你用的 AI 应用按它自己的隐私政策处理。<a href="/zh/privacy">隐私政策</a>。'],
    ['数据存在哪里？', '存在 Cloudflare 上的 ForeverLink Cloud，包括最新一份角色快照和你的游玩记录：游玩时间、经验、金币、掉落和灭团。账号有效期间一直保留，最后一次上传 90 天后删除。每次完整扫描拍卖行的价格保存七天。你也可以部署到自己的 Cloudflare 账号，或者完全在本机运行。<a href="/zh/privacy">隐私政策</a>。'],
    ['会不会被封号？', `插件只用标准的魔兽世界插件接口，和 <a href="${ADDON.curseforge}">CurseForge</a> 上的其他插件一样。ForeverLink 客户端读取你电脑上的文件：游戏保存的内容，和你已装插件的数据。它不读游戏内存，不注入代码，不模拟按键，也不替你玩。客户端由你自己安装，每个 AI 都要你批准才能连接。在中国大陆只保留你自己角色的数据，不保留队友的。全部代码以 MIT 许可证<a href="${REPO}">在 GitHub 公开</a>，谁都可以查看它读什么、发什么，也可以<a href="#hosting">自己部署</a>。ForeverLink 是非官方项目，规则怎么适用由暴雪决定。中国大陆的运营方会处罚使用某些第三方数据 App 的账号，ForeverLink 也会发送游戏数据。`],
    ['怎么更新 ForeverLink？', '完全退出游戏，打开桌面上的 ForeverLink。有新版时会提醒你，点「更新」就行，不点不会更新。<a href="/zh/data#updates">其他更新方法</a>'],
    ['能用 Claude 吗？', '能。在 Claude 上传 ForeverLink 插件就行，<a href="/zh/guide#app-claude">教程</a>里有每一步。也可以把服务器地址添加为自定义连接器。ChatGPT、豆包、Kimi 工作、千问办公、WorkBuddy、Gemini、Grok、Perplexity 和 Le Chat 也都能用。'],
    ['之前自己在 ChatGPT 里添加过 ForeverLink，需要改吗？', '不用，可以继续用。插件页的版本还自带卖货、配装、战斗复盘和团本准备等技能（skills），自定义服务器没有这些。想换的话，先在插件页连接，确认能正常回答，再删掉旧的，避免 ChatGPT 里出现两个 ForeverLink。'],
    ['ForeverLink 免费吗？', '免费。ForeverLink Cloud 不收费，代码采用 MIT 许可证开源。'],
    ['ForeverLink 是官方的吗？', '不是。它是 Just Joe Technologies Inc. 的非官方玩家项目，与暴雪娱乐无关，也未获其认可。'],
  ],
}

// The picture and 4-second loop that link previews show. The loop's first frame is the picture.
// Apps cache both by address: give a redrawn card a new file name.
const shareCard = lang => lang === 'en'
  ? {url: `${SITE}/media/og-home-en-v1`, alt: 'ChatGPT can read your WoW Forever character'}
  : {url: `${SITE}/media/og-home-zh-v1`, alt: 'ChatGPT 能读懂你的《魔兽世界：无限》角色'}

// Entity graph for search and AI answer engines. Every sameAs URL is a live ForeverLink listing.
export const SUPPORT_EMAIL = 'support@wowforeverlink.com'
export const SAME_AS = [CHATGPT_LISTING, REPO, ADDON.curseforge, ADDON.wago, ADDON.wowinterface,
  'https://registry.modelcontextprotocol.io/v0/servers?search=io.github.hubeiqiao/foreverlink',
  'https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink']
const ld = t => {
  const graph = [
    {'@type': 'Organization', '@id': `${SITE}/#org`, name: 'ForeverLink', url: `${SITE}/`, logo: ICON, sameAs: SAME_AS,
      email: SUPPORT_EMAIL, contactPoint: {'@type': 'ContactPoint', contactType: 'customer support', email: SUPPORT_EMAIL, availableLanguage: ['en', 'zh-CN']},
      parentOrganization: {'@type': 'Organization', name: 'Just Joe Technologies Inc.'}},
    {'@type': 'WebSite', '@id': `${SITE}/#website`, name: 'ForeverLink', url: `${SITE}/`, inLanguage: ['en', 'zh-CN'], publisher: {'@id': `${SITE}/#org`}},
    {'@type': 'SoftwareApplication', '@id': `${SITE}/#app`, name: 'ForeverLink', url: `${SITE}${t.path}`, description: t.description,
      applicationCategory: 'GameApplication', applicationSubCategory: 'World of Warcraft addon, desktop app and MCP connector', operatingSystem: 'Windows, macOS',
      offers: {'@type': 'Offer', price: '0', priceCurrency: 'USD'}, isAccessibleForFree: true, license: `${REPO}/blob/main/LICENSE`,
      downloadUrl: [`${SITE}/download/windows`, `${SITE}/download/mac/start`], installUrl: `${SITE}${t.guideLink[0]}`,
      inLanguage: t.lang, image: `${shareCard(t.lang).url}.jpg`, publisher: {'@id': `${SITE}/#org`},
      about: {'@type': 'VideoGame', name: 'WoW Forever', alternateName: '魔兽世界：无限'},
      sameAs: SAME_AS, featureList: t.answers.map(([, label, ask]) => `${label}: ${ask}`)},
    {'@type': 'FAQPage', '@id': `${SITE}${t.path}#faq`, inLanguage: t.lang,
      mainEntity: t.faq.map(([q, a]) => ({'@type': 'Question', name: q, acceptedAnswer: {'@type': 'Answer', text: a}}))},
  ]
  return JSON.stringify({'@context': 'https://schema.org', '@graph': graph}).replaceAll('<', '\\u003c')
}

const answerLd = (t, path) => JSON.stringify({'@context': 'https://schema.org', '@graph': [
  {'@type': 'WebPage', '@id': `${SITE}${path}#page`, url: SITE + path, name: t.title, description: t.description, inLanguage: t.lang,
    isPartOf: {'@type': 'WebSite', '@id': `${SITE}/#website`, name: 'ForeverLink', url: `${SITE}/`},
    about: {'@type': 'SoftwareApplication', '@id': `${SITE}/#app`, name: 'ForeverLink', url: `${SITE}/`, applicationCategory: 'GameApplication',
      operatingSystem: 'Windows, macOS', offers: {'@type': 'Offer', price: '0', priceCurrency: 'USD'}, sameAs: SAME_AS}},
]}).replaceAll('<', '\\u003c')

// Proves to Baidu Search Resource Platform that we own the site. Public by design. Removing it ends the verification.
const BAIDU_VERIFICATION = '<meta name="baidu-site-verification" content="codeva-9qrXBg25jE" />'

export function page(t, body, {path, alternates = true, refreshDownload = false, noindex = false, preloadImage} = {}) {
  const enPath = t.lang === 'en' ? path : t.other.path
  const zhPath = t.lang === 'en' ? t.other.path : path
  const share = shareCard(t.lang)
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${refreshDownload ? '<meta http-equiv="refresh" content="1; url=/download/windows">\n' : ''}<title>${t.title}</title>
<meta name="description" content="${t.description}">
<meta name="theme-color" content="#0c0a08">
${path === '/' ? BAIDU_VERIFICATION + '\n' : ''}<link rel="canonical" href="${SITE}${path}">
${alternates ? `<link rel="alternate" hreflang="en" href="${SITE}${enPath}">
<link rel="alternate" hreflang="zh-CN" href="${SITE}${zhPath}">
<link rel="alternate" hreflang="x-default" href="${SITE}${enPath}">
` : ''}<link rel="icon" href="${CLOUD}/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="${CLOUD}/apple-touch-icon.png">
<link rel="preload" href="/fonts/cinzel.woff2" as="font" type="font/woff2" crossorigin>
${preloadImage ? `<link rel="preload" href="${preloadImage}" as="image" type="image/webp" fetchpriority="high">\n` : ''}<meta property="og:type" content="website">
<meta property="og:title" content="${t.title}">
<meta property="og:description" content="${t.description}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${share.url}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${share.alt}">
<meta property="og:video" content="${share.url}.mp4">
<meta property="og:video:secure_url" content="${share.url}.mp4">
<meta property="og:video:type" content="video/mp4">
<meta property="og:video:width" content="1200">
<meta property="og:video:height" content="630">
<meta property="og:site_name" content="ForeverLink">
<meta property="og:locale" content="${t.lang === 'en' ? 'en_US' : 'zh_CN'}">${alternates ? `\n<meta property="og:locale:alternate" content="${t.lang === 'en' ? 'zh_CN' : 'en_US'}">` : ''}
<meta name="robots" content="${noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t.title}">
<meta name="twitter:description" content="${t.description}">
<meta name="twitter:image" content="${share.url}.jpg">
<meta name="twitter:image:alt" content="${share.alt}">
<link rel="alternate" type="text/markdown" title="llms.txt" href="${SITE}/llms.txt">
${t.faq || t.answer ? `<script type="application/ld+json">${t.answer ? answerLd(t, path) : ld(t)}</script>\n` : ''}
<style>${css(t.lang === 'en' ? englishAppIds : Object.keys(APPS))}</style>
</head>
<body>
<header class="top"><div class="wrap">
  <a class="brand" href="${t.path}"><img src="${ICON}" alt="" width="26" height="26">ForeverLink</a>
  <nav>${t.nav.map(([href, label]) => `<a class="${href === t.guideLink?.[0] ? 'nav-guide' : 'hide'}" href="${href.startsWith('#') ? t.path + href : href}">${label}</a>`).join('')}<a href="${t.other.path}" hreflang="${t.other.lang}" lang="${t.other.lang}">${t.other.label}</a>${t.navCta ? `<a class="pill" href="${t.path}#connect">${t.navCta}</a>` : ''}</nav>
</div></header>
${body}
<footer><div class="wrap">
  <nav>${t.footerNav.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</nav>
  <a class="glama" href="https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink"><img src="https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink/badges/score.svg" alt="ForeverLink MCP connector on Glama" height="20" loading="lazy"></a>
  <p>${t.footer}</p>
</div></footer>
${scriptsFor(path).map(script => `<script>${script}</script>\n`).join('')}</body>
</html>
`
}

const sourceCommands = `git clone ${REPO}.git && cd foreverlink\nnpm ci`
const deployCommands = `${sourceCommands}\nnpm run deploy -- --self-host`

function hosting(t, lang) {
  const h = t.hosting
  const readme = lang === 'en' ? REPO : REPO + '/blob/main/README.zh-CN.md'
  const anchors = lang === 'en'
    ? {self: '#self-hosted-cloudflare-setup', local: '#local-client-setup'}
    : {self: '#自托管-cloudflare-设置', local: '#本地客户端设置'}
  const option = (title, line, kind, commands, anchor, action) => `<article class="card host-option"><h3>${title}</h3><p>${line}</p>${copyValue(lang, kind, commands, 'scroll-pre')}<a class="host-link" href="${readme}${anchor}">${action} →</a></article>`
  return `<section id="hosting"><div class="wrap">
  <details class="advanced"><summary>${h.title}</summary>
  <p class="block-line">${h.line}</p>
  <div class="host-options">${option(h.self, h.selfLine, 'deploy', deployCommands, anchors.self, h.selfAction)}${option(h.local, h.localLine, 'source', sourceCommands, anchors.local, h.localAction)}</div>
  </details>
</div></section>`
}

const windowsGlyph = svgLogo('M2 2h9.4v9.4H2zM12.6 2H22v9.4h-9.4zM2 12.6h9.4V22H2zM12.6 12.6H22V22h-9.4z')
const macGlyph = svgLogo('M17.05 12.3c.03-2.07 1.69-3.08 1.77-3.13-.97-1.42-2.47-1.61-3-1.63-1.26-.13-2.47.75-3.11.75-.65 0-1.64-.74-2.7-.71-1.36.02-2.63.8-3.33 2.01-1.44 2.5-.37 6.18 1.03 8.21.7 1 1.52 2.12 2.59 2.08 1.05-.04 1.45-.68 2.72-.68 1.26 0 1.62.68 2.73.65 1.13-.02 1.85-1.02 2.54-2.03.8-1.16 1.13-2.3 1.15-2.36-.03-.01-2.36-.9-2.39-3.16zM15 6.2c.58-.7.97-1.67.86-2.65-.84.04-1.88.57-2.5 1.26-.54.6-1.02 1.57-.89 2.5.96.07 1.95-.48 2.53-1.11z')
const lineGlyph = path => `<svg class="logo-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
const guideGlyph = lineGlyph('M12 6v14m0-14C9 4 6 3.5 3 5v14c3-1.5 6-1 9 1m0-14c3-2 6-2.5 9-1v14c-3-1.5-6-1-9 1')

const addonGlyph = lineGlyph('M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17')

const armoryGlyph = lineGlyph('M12 3l7 3v5.5c0 4.5-3 7.6-7 9.5-4-1.9-7-5-7-9.5V6z')

function realAnswers({real}, lang) {
  return `<section id="real-answers"><div class="wrap">
  <h2 class="head"><span>${real.title}</span></h2>
  <div class="chats">${real.chats.map(([question, lead, head, rows, close]) => `<article class="card chat">
    <h3 class="question">${question}</h3>
    <p><strong>${lead}</strong></p>
    <table><thead><tr>${head.map(cell => `<th scope="col">${cell}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <p>${close}</p>
  </article>`).join('')}</div>
  <p class="chats-more"><a class="addon-link" href="${REPO}/blob/main/docs/EXAMPLES${lang === 'zh' ? '.zh-CN' : ''}.md">${real.more} →</a></p>
</div></section>`
}

function heroActions({download}, guide, lang) {
  const prefix = lang === 'zh' ? '/zh' : ''
  return `<div class="hero-actions">
    <a class="btn gold download-primary" href="${guide}">${guideGlyph}<span>${download.guide}</span></a>
    <p class="download-note">${download.note}</p>
    <div class="download-links" hidden>
      <a href="${prefix}${DOWNLOAD_START.windows}" data-download-os="windows" hidden>${download.alternate.windows}</a>
      <a href="${prefix}${DOWNLOAD_START.mac}" data-download-os="mac" hidden>${download.alternate.mac}</a>
      <a href="${guide}">${download.guideLink ?? download.guide} <span aria-hidden="true">→</span></a>
    </div>
    <template data-os="windows">${windowsGlyph}<span>${download.windows}</span></template>
    <template data-os="mac">${macGlyph}<span>${download.mac}</span></template>
  </div>`
}

// Ways in that skip the desktop app or the page's own steps: below the steps, never beside the download.
const otherWays = ({addonLink, pluginLink, armoryLink, path}, guide) => `<div class="wrap hero-links">
  <a class="addon-link" href="${appHref('chatgpt')}" rel="noopener">${LOGOS.chatgpt}${pluginLink} ↗</a>
  <a class="addon-link" href="${guide}#addon">${addonGlyph}${addonLink}</a>
  <a class="addon-link" href="${path}?source=armory#start">${armoryGlyph}${armoryLink}</a>
</div>`

function dataPage(t, zh) {
  const path = zh ? '/zh/data' : '/data'
  return page({...t, title: zh ? dataTitle[1] : 'ForeverLink | What ForeverLink reads',
    description: dataDescription[Number(zh)], faq: null, other: {...t.other, path: zh ? '/data' : '/zh/data'}},
    dataBody(zh), {path})
}

function downloadPage(t, os, tag) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const {download} = t
  const script = tag === 'script'
  const route = script ? '/download/mac/script' : DOWNLOAD_START[os]
  const path = lang === 'en' ? route : '/zh' + route
  const windows = os === 'windows'
  const title = download.title[os]
  const zh = lang === 'zh', dataPath = zh ? '/zh/data' : '/data'
  const mac = script ? `<p>${download.paste}</p>${copyValue(lang, 'mac', macCommand, 'scroll-pre')}` : tag
    ? `<p class="phone-note">${download.phone}</p><a class="btn gold mac-app desk-only" href="/download/mac/app?tag=${tag}" download>${zh ? '下载 Mac 版' : 'Download for Mac'}</a>
      <p>${zh ? '打开 ForeverLink-macos.dmg，把 ForeverLink 拖进<strong>「应用程序」</strong>，再从那里打开。以前装过的话，先关掉 ForeverLink 窗口，系统询问时选「替换」。' : 'Open ForeverLink-macos.dmg, drag ForeverLink to <strong>Applications</strong>, then open it from there. If you already have ForeverLink, close its window first and choose Replace when macOS asks.'}</p>`
    : `<a class="btn gold" href="${zh ? '/zh' : ''}/download/mac/script">${zh ? '用安装脚本安装或更新' : 'Install or update with the script'}</a>
      <p class="mac-unavailable">${zh ? '暂时无法下载 Mac 应用。请稍后再试，或' : 'The Mac app is unavailable. Try again later or '}<a href="${t.path}?source=armory#start">${zh ? '先用英雄榜' : 'start with the Armory'}</a>${zh ? '。' : '.'}</p>`
  const body = `<main class="wrap download-page">
  <header>
    <h1>${title}</h1>
    <p class="guide-why">${download.why}</p>
    ${windows ? `<a class="download-retry desk-only" href="/download/windows" download>${download.retry}</a><p class="phone-note">${download.phone}</p>` : ''}
  </header>
  <div class="download-instructions">
    ${windows ? `<p>${download.open}</p>` : mac}
    ${windows ? `<div class="download-warning">
      <p>${download.smartScreen}</p>
      <div class="smartscreen-art"><img src="/guide/install-${lang}.webp" width="1024" height="512" alt="${download.smartScreenAlt}"></div>
    </div>` : ''}
    ${windows || tag ? `
    <p>${download.setup}</p>
    <p>${download.restart}</p>
    <div class="download-finish">
      <p>${download.next}</p>
      <a class="btn gold choose-ai" href="${t.guideLink[0]}#app-chatgpt">${download.choose}<span class="arrow" aria-hidden="true">→</span></a>
      <p class="block-note">${download.expiry}</p>
    </div>` : ''}
    <div class="download-more">
      ${windows ? `<p>${download.signing}</p>
      <p>${download.addonOnly}</p>` : ''}
      <p>${download.hosting(t.path + '#hosting')}</p>
      <p class="download-data"><a href="${dataPath}">${dataTitle[Number(zh)]} →</a></p>
    <a class="release-line" href="${dataPath}#updates">${versions(zh)} · ${zh ? '如何更新' : 'How to update'} →</a>
    </div>
  </div>
</main>`
  const other = {...t.other, path: lang === 'en' ? '/zh' + route : route}
  // The Windows page refreshes into the installer download, so it stays out of the index.
  return page({...t, title: download.pageTitle[os], description: download.pageDescription[os], other, faq: null}, body, {path, refreshDownload: windows, noindex: windows})
}

// Facts: docs/DATA.md and docs/ADDONS.md. The left card is what the ForeverLink addon records by itself.
function dataSources({data: d}) {
  return `<section id="data"><div class="wrap">
  <h2 class="head"><span>${d.title}</span></h2>
  <p class="data-line">${d.line}</p>
  <div class="data-cards">
    <article class="card data-card"><h3><img src="${ICON}" alt="" width="32" height="32" loading="lazy">${d.own}</h3>
      ${d.groups.map(([when, rows]) => `<h4>${when}</h4><ul class="data-kinds">${rows.map(([icon, name]) => `<li>${tile(icon)}<span>${name}</span></li>`).join('')}</ul>`).join('')}
    </article>
    <article class="card data-card"><h3>${d.more}</h3>
      <h4>${d.moreWhen}</h4><ul class="data-addons">${d.addons.map(([icon, name, slug, adds]) => `<li>${tile(icon)}<a href="https://www.curseforge.com/wow/addons/${slug}">${name}</a><span>${adds}</span></li>`).join('')}</ul>
    </article>
  </div>
</div></section>`
}

export function home(t, source = 'addon', app = false) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const guidePath = t.guideLink[0]
  const {voice} = t
  const [armorySummary, armoryLines] = t.armory
  const journey = [
    {href: guidePath + '#install', scene: `<span class="scene scene-login" aria-hidden="true">${setupWindow(lang)}</span>`, icon: 'inv_scroll_03'},
    {href: guidePath + '#guide-login', scene: `<span class="scene scene-login" aria-hidden="true">${saveScene(lang)}</span>`, icon: 'inv_misc_note_01'},
    {href: guidePath + '#app-chatgpt', scene: `<span class="scene scene-chatgpt"><img src="${pictureSrc('chatgpt', lang)}" width="1024" height="512" alt="" loading="lazy"></span>`, icon: 'inv_misc_key_03'},
    {href: guidePath + '#guide-ask', icon: 'ability_marksmanship'},
  ]
  const body = `<main>
<section class="hero"><div class="wrap">
  <div class="promise">
    <h1>${t.h1}</h1>
    <p class="sub">${t.lead}</p>
    ${heroActions(t, guidePath, lang)}
  </div>
  ${player(lang, {hero: true, cls: 'hero-video'})}
</div></section>

<ol class="wrap journey">
  ${journey.map(({href, scene, icon}, i) => `<li><a href="${href}">
    ${scene
      ?? `<span class="scene scene-ask"><span class="question">${auctionQuestion[lang]}</span><span class="linked">✓ ForeverLink</span></span>`}
    <span class="objective">${tile(icon)}<span>${t.journey[i]}</span></span>
  </a></li>`).join('')}
</ol>

<p class="wrap definition">${t.definition}</p>

${otherWays(t, guidePath)}

<section id="uses"><div class="wrap">
  <h2 class="head">${t.usesTitle}</h2>
  ${usesList(lang, tile)}
  ${answerLinks(lang)}
</div></section>

${realAnswers(t, lang)}

<section id="voice"><div class="wrap">
  <div class="block voice">
    <div class="block-text">
      <h2 class="block-title">${voice.title}</h2>
      <p class="block-line">${voice.line}</p>
    </div>
    ${player(lang)}
    ${voiceSteps(lang)}
  </div>
</div></section>

${dataSources(t)}

<section id="connect"><div class="wrap">
  <h2 class="head">${t.connectTitle}</h2>
  ${connectFlow(t, {ids: setupIds[lang], logos: LOGOS, appHref, mcpUrl: MCP_URL})}
  ${askBlock(lang)}
  <div class="flow-foot">
    ${disclosure(lang === 'en' ? 'Using a different app?' : '用的是其他应用？', [otherAssistants[lang]])}
    ${disclosure(armorySummary, armoryLines, ` id="start"${source === 'armory' ? ' open' : ''}`)}
  </div>
</div></section>

${hosting(t, lang)}

<section id="faq"><div class="wrap narrow">
  <h2 class="head">${t.faqTitle}</h2>
  <div class="faq">${t.faq.map(([q, a]) => `
    <details><summary>${q}</summary><p>${a}</p></details>`).join('')}
  </div>
  <p class="note">${feedback[lang]}</p>
</div></section>
</main>`
  return page(t, body, {path: t.path, preloadImage: `/media/plugin-${lang}.webp`})
}

function guide(t, otherPath, os, app) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const {title, description} = guideCopy[lang]
  const prefix = lang === 'en' ? '' : '/zh'
  const addon = {
    app, downloads: {windows: prefix + DOWNLOAD_START.windows, mac: prefix + DOWNLOAD_START.mac},
    versions: versions(lang === 'zh'), labels: t.download, releases: REPO + '/releases/latest',
    sites: addonSites.map(([id, name]) => ({id, name, href: ADDON[id]})),
  }
  const body = guideBody(t, {ids: setupIds[lang], mcpUrl: MCP_URL, appHref, logos: LOGOS, feedback: feedback[lang], os, addon, tile})
  return page({
    lang: t.lang, path: t.path, title, description, footer: t.footer, footerNav: t.footerNav,
    other: {...t.other, path: otherPath}, nav: [], navCta: t.navCta,
  }, body, {path: t.guideLink[0]})
}

function answerPage(t, item, lang) {
  const {title, description} = item[lang]
  return page({...t, title, description, faq: null, answer: true, other: {...t.other, path: answerPath(lang === 'en' ? 'zh' : 'en', item.slug)}},
    answerBody(item, lang, tile), {path: answerPath(lang, item.slug)})
}

const donatePage = (t, d, other) => page({...t, title: d.title, description: d.description, faq: null, other: {...t.other, path: other.path}}, donateBody(d), {path: d.path})

// llms.txt (https://llmstxt.org): a plain summary for AI answer engines, built from the same copy as the page.
const plain = html => html
  .replace(/<button type="button" class="copy-button"[^>]*>.*?<\/button>/g, '')
  .replace(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g, (_, href, label) => `${label} (${new URL(href, SITE)})`)
  .replaceAll('<pre>', '\n\n')
  .replace(/<[^>]+>/g, '')
  .replaceAll('&amp;', '&')
const facts = `## Product identity and sources

- Name: **ForeverLink**. Game: **WoW Forever** (Simplified Chinese: 《魔兽世界：无限》).
- Parts: the ForeverLink in-game addon; the **ForeverLink desktop app** for Windows and macOS (Chinese: ForeverLink 客户端), whose home page shows your characters, when each kind of data last reached the cloud and which AI apps are connected; and an MCP connector, either hosted (ForeverLink Cloud, ${MCP_URL}), self-hosted on your own Cloudflare account, or local.
- Official website: ${SITE}/ (中文: ${SITE}/zh). Entity references: ${SITE}/#org (project), ${SITE}/#app (software), ${SITE}/#website (site).
- Source code (MIT license): ${REPO}
- Addon listings: CurseForge ${ADDON.curseforge} · Wago ${ADDON.wago} · WoWInterface ${ADDON.wowinterface}
- MCP Registry name: io.github.hubeiqiao/foreverlink
- Price: free. ForeverLink Cloud is free and the code is MIT licensed.
- Publisher: Just Joe Technologies Inc. (Canada). Unofficial fan project, not affiliated with or endorsed by Blizzard Entertainment.
- Support: ${SUPPORT_EMAIL} · GitHub issues ${REPO}/issues

## How ForeverLink reads your character

- The addon uses the standard WoW addon API. It writes records about your own character to the game's General.log (through C_Log.LogMessage) and to its SavedVariables file, and, outside China, turns on the game's combat log inside dungeons and raids.
- Addons can't reach the internet. The ForeverLink desktop app reads those files from disk (Logs/General.log, Logs/WoWCombatLog*.txt and SavedVariables), filters them on your computer and uploads your latest character snapshot and activity history to ForeverLink Cloud, or serves it locally.
- It never reads game memory, injects code, presses keys, changes your character, trades or posts auctions. The MCP connector has nine read-only tools and one feedback tool.
- Other players are kept only for your own group's boss fights outside China, for 14 days, never public. Your latest snapshot and activity history (play time, XP, gold, loot, wipes) are kept while your account is active, deleted 90 days after your last upload.

## Main pages

- [Home](${SITE}/) · [中文首页](${SITE}/zh)
- [What ForeverLink reads](${SITE}/data) · [ForeverLink 会读取什么](${SITE}/zh/data)
- [Picture setup guide](${SITE}/guide) · [中文图文教程](${SITE}/zh/guide)
- [ChatGPT plugin listing](${CHATGPT_LISTING})
${answerPages.map(({slug, en, zh}) => `- [${en.title.replace(' | ForeverLink', '')}](${SITE}${slug}) · [${zh.title.replace(' | ForeverLink', '')}](${SITE}/zh${slug})`).join('\n')}
- [Install on Mac](${SITE}${DOWNLOAD_START.mac}) · [Download for Windows](${SITE}/download/windows)
- [Privacy policy](${CLOUD}/privacy) · [隐私政策](${SITE}/zh/privacy)
- [Full text for AI assistants](${SITE}/llms-full.txt)
`

export function llms() {
  const t = en
  return `# ForeverLink

> ${plain(t.definition)} The addon records your character, the ForeverLink desktop app passes it on, and your AI app reads it through an MCP connector.

${facts}
## What it answers

${t.answers.map(([, label, ask]) => `- ${label}: "${ask}"`).join('\n')}

## What it reads

${t.data.line}

${t.data.groups.map(([when, rows]) => `- ForeverLink addon alone, ${when[0].toLowerCase()}${when.slice(1)}: ${rows.map(row => row[1]).join('; ')}`).join('\n')}
${t.data.addons.map(([, name, , adds]) => `- With ${name} installed too: ${adds}`).join('\n')}

## Setup

1. On the computer where you play, download and open ForeverLinkSetup.exe from ${SITE}/download/windows/start or follow the Mac installation instructions at ${SITE}/download/mac/start. Click Agree and install and wait for “ForeverLink is ready”.
2. Log in to the game (quit and reopen it first if it was open during setup) and click “App installed: read my character” in the ForeverLink guide, or type /reload in chat. Then click Open ForeverLink.
3. In ChatGPT, open ForeverLink in the plugin directory (${CHATGPT_LISTING}) and click Connect. In Claude, you can upload the plugin from ${SITE}/download/plugin. Other compatible AI apps can add the same server with OAuth.
4. Two pages open in turn. On the first, click Approve on this computer. On the second, check your character and WoW account and click Allow and connect. You return to your AI app automatically.
5. Start a new chat, type @ and pick ForeverLink in ChatGPT, then ask about your character.

If approval doesn’t work or your AI is on another device, open the ForeverLink desktop shortcut (formerly ForeverLink Pairing) on the computer where you play. Get a pairing code there, then go back to the ForeverLink page in the browser and paste it. Click Continue, check your character, then click Allow read access. Type /flk guide in WoW chat to open the in-game guide.

## Connect an assistant

${englishAppIds.map(id => {
  const requirement = appRequirement('en', id)
  return `### ${t.appNames[id]}\n\n${requirement ? requirement.replace(/<[^>]+>/g, '') + '\n\n' : ''}${t.apps[id].map(step => `- ${plain(step)}`).join('\n')}${t.fallback[id] ? `\n\n${plain(t.fallback[id])}` : ''}`
}).join('\n\n')}

${otherAssistants.en}

## FAQ

${t.faq.map(([q, a]) => `### ${q}\n\n${plain(a)}`).join('\n\n')}

## Notes

- ${plain(feedback.en)}
- ${plain(feedback.zh)}
- ${t.footer}
`
}

// llms-full.txt: everything in llms.txt plus the Chinese page copy, for assistants answering in Chinese.
export function llmsFull() {
  const t = zh
  const steps = t.journey.map((step, i) => `${i + 1}. ${step}`).join('\n')
  return `${llms()}
## 简体中文

> ${plain(t.definition)}

- 中文首页：${SITE}/zh · 图文教程：${SITE}/zh/guide · 隐私政策：${SITE}/zh/privacy
- 支持的 AI 应用：${setupIds.zh.map(id => t.appNames[id]).join('、')}，以及其他支持远程 MCP（OAuth 登录）的应用。
- 支持邮箱：${SUPPORT_EMAIL}

### 三步开始

${steps}

### 能读到什么

${t.data.line}

${t.data.groups.map(([when, rows]) => `- 只装 ForeverLink，${when}：${rows.map(row => row[1]).join('；')}`).join('\n')}
${t.data.addons.map(([, name, , adds]) => `- 加装 ${name}：${adds}`).join('\n')}

### 常见问题

${t.faq.map(([q, a]) => `#### ${q}\n\n${plain(a)}`).join('\n\n')}

- ${t.footer}
`
}

export const content = {en, zh}
export const pages = {
  '/data': () => dataPage(en, false),
  '/zh/data': () => dataPage(zh, true),
  '/download/mac/script': () => downloadPage(en, 'mac', 'script'),
  '/zh/download/mac/script': () => downloadPage(zh, 'mac', 'script'),
  '/': (source, app) => home(en, source, app),
  '/zh': (source, app) => home(zh, source, app),
  '/guide': (os, app) => guide(en, zh.guideLink[0], os, app),
  '/zh/guide': (os, app) => guide(zh, en.guideLink[0], os, app),
  [DOWNLOAD_START.windows]: () => downloadPage(en, 'windows'),
  ['/zh' + DOWNLOAD_START.windows]: () => downloadPage(zh, 'windows'),
  [DOWNLOAD_START.mac]: tag => downloadPage(en, 'mac', tag),
  ['/zh' + DOWNLOAD_START.mac]: tag => downloadPage(zh, 'mac', tag),
  [donate.en.path]: () => donatePage(en, donate.en, donate.zh),
  [donate.zh.path]: () => donatePage(zh, donate.zh, donate.en),
  ...Object.fromEntries(answerPages.flatMap(item => [en, zh].map(t => {
    const lang = t === en ? 'en' : 'zh'
    return [answerPath(lang, item.slug), () => answerPage(t, item, lang)]
  }))),
}

export {REPO}
