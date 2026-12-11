// Pages for wowforeverlink.com. Content is author-written HTML; nothing here comes from a request.
import {css} from './style.mjs'
import {approvalFlow, claudeFallback, claudeSteps, copyUrl, copyValue, guideBody, guideCopy, macCommand, otherAssistants, remoteAssistantSteps} from './guide.mjs'

export const SITE = 'https://wowforeverlink.com'
export const CLOUD = 'https://mcp.wowforeverlink.com'
export const MCP_URL = CLOUD + '/mcp'
// Game icons come from Wowhead's icon CDN, as in the README diagrams; they are not stored in this repository.
export const ICON_CDN = 'https://wow.zamimg.com'
const ICON = CLOUD + '/icon.png'
const REPO = 'https://github.com/hubeiqiao/foreverlink'
const issueLink = `<a href="${REPO}/issues">GitHub</a>`
const xProfile = 'https://x.com/hubeiqiao'
const feedback = {
  en: `Questions or bugs? Open an issue on ${issueLink} or message <a href="${xProfile}">@hubeiqiao on X</a>.`,
  zh: `有问题欢迎反馈：在 ${issueLink} 提 issue，或在 <a href="${xProfile}">X 上找 @hubeiqiao</a>。`,
}
const CF = 'https://www.curseforge.com/wow/addons/'
const ADDON = {curseforge: CF + 'foreverlink', wago: 'https://addons.wago.io/addons/foreverlink', wowi: 'https://www.wowinterface.com/downloads/info27374-ForeverLink.html'}
export const APPS = {
  chatgpt: 'https://chatgpt.com',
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
  workbuddy: '<img class="logo-img" src="/logos/workbuddy.svg" alt="" width="20" height="20">',
  doubao: '<img class="logo-img" src="/logos/doubao.png" alt="" width="20" height="20">',
  qwen: '<img class="logo-img" src="/logos/qwenwork.png" alt="" width="20" height="20">',
  kimi: '<img class="logo-img" src="/logos/kimi.png" alt="" width="20" height="20">',
}
const tile = (name, size = '') =>
  `<i class="tile${size ? ' ' + size : ''}"><span><img src="${ICON_CDN}/images/wow/icons/large/${name}.jpg" alt="" width="56" height="56" loading="lazy"></span></i>`
// Hero icons drifting at the far edges on wide screens.
const SLOTS = ['inv_helmet_01', 'inv_jewelry_amulet_03', 'inv_shoulder_01', 'inv_misc_cape_05', 'inv_chest_chain_05', 'inv_gauntlets_05', 'inv_boots_05', 'inv_weapon_bow_07']
const DRIFT = ['inv_misc_head_dragon_01', 'inv_jewelry_talisman_11', 'inv_misc_coin_01', 'ability_hunter_beasttaming', 'inv_chest_plate04', 'inv_ammo_arrow_02', 'spell_fire_firearmor', 'inv_misc_bag_08', 'inv_scroll_03', 'trade_engraving']
const workbuddyConfig = `{"mcpServers": {"foreverlink": {"type": "http", "url": "${MCP_URL}"}}}`
const kimiMessage = `把远程 MCP 服务器 ${MCP_URL} 做成个人插件。id 用 foreverlink，显示名称用 ForeverLink。服务器使用标准 MCP OAuth 登录，不要设置 token 或 header。验证通过后，把它注册到我的个人插件市场。`
export const copyScript = `
function copySelection(value) {
  const selection = window.getSelection()
  const previous = Array.from({length: selection.rangeCount}, (_, i) => selection.getRangeAt(i))
  const range = document.createRange()
  range.selectNodeContents(value)
  selection.removeAllRanges()
  selection.addRange(range)
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    selection.removeAllRanges()
    previous.forEach(range => selection.addRange(range))
  }
}

for (const button of document.querySelectorAll('.copy-button')) {
  const value = button.previousElementSibling
  const label = button.firstElementChild
  const idle = label.textContent
  let reset
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(value.textContent)
    } catch {
      if (!copySelection(value)) return
    }
    label.textContent = button.dataset.copied
    button.dispatchEvent(new Event('copied', {bubbles: true}))
    clearTimeout(reset)
    reset = setTimeout(() => { label.textContent = idle }, 1500)
  })
  button.hidden = false
}
`

export const downloadScript = `
const actions = document.querySelector('.hero-actions')
const start = actions.querySelector('.download-start')
const primary = actions.querySelector('.download-primary')
const alternatives = [...actions.querySelectorAll('[data-download-os]')]
const windowsNext = actions.querySelector('.windows-next')
const macCommand = actions.querySelector('.mac-command')
const macNext = actions.querySelector('.mac-next')
const macHint = actions.querySelector('.mac-hint')

function selectOS(os) {
  actions.dataset.os = os
  primary.href = alternatives.find(link => link.dataset.downloadOs === os).href
  primary.replaceChildren(actions.querySelector('template[data-os="' + os + '"]').content.cloneNode(true))
  for (const link of alternatives) link.hidden = link.dataset.downloadOs === os
  actions.querySelector('.download-links').hidden = false
  actions.querySelector('.download-note').hidden = true
  if (os === 'mac') {
    primary.setAttribute('aria-controls', macCommand.id)
    primary.setAttribute('aria-expanded', String(!macCommand.hidden))
  } else {
    primary.removeAttribute('aria-controls')
    primary.removeAttribute('aria-expanded')
  }
}

function handleDownload(event, os) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (os === 'mac') {
    event.preventDefault()
    if (actions.dataset.os !== os) selectOS(os)
    macCommand.hidden = false
    primary.setAttribute('aria-expanded', 'true')
    macCommand.querySelector('.copy-button').focus({preventScroll: true})
  } else if (os === 'windows') {
    if (actions.dataset.os !== os) selectOS(os)
    macCommand.hidden = true
    actions.dataset.downloaded = ''
    start.inert = true
    windowsNext.inert = false
    windowsNext.querySelector('h2').focus({preventScroll: true})
  }
}

primary.addEventListener('click', event => handleDownload(event, actions.dataset.os))
for (const link of alternatives) link.addEventListener('click', event => handleDownload(event, link.dataset.downloadOs))
macCommand.addEventListener('copied', () => {
  macHint.textContent = macHint.dataset.next
  macNext.hidden = false
})

const platform = navigator.userAgentData?.platform || navigator.platform
const mobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
if (!mobile && /^win/i.test(platform)) selectOS('windows')
else if (!mobile && /^mac/i.test(platform) && navigator.maxTouchPoints < 2) selectOS('mac')
`

// Supported addons (README "Addons"). [icon, name, link, unlocks en, unlocks zh, tier]
const addons = [
  ['inv_misc_book_09', 'Questie', CF + 'questie', 'Quest chains, prerequisites and givers', '任务链、前置任务和任务发布人', 'rec'],
  ['inv_misc_coin_02', 'Auctionator', CF + 'auctionator', 'Saved prices, history and live market', '保存的价格、历史和实时行情', 'rec'],
  ['inv_misc_note_01', 'Journalator', CF + 'journalator', 'Gold ledger and gold per hour', '金币账本和每小时收入', 'rec'],
  ['inv_misc_bag_10', 'Syndicator', CF + 'syndicator', 'Saved bags, bank, mail and cash', '保存的背包、银行、邮件和金币', 'rec'],
  ['inv_misc_bag_07_green', 'BagBrother', CF + 'bagbrother', 'Saved gear, bags and characters, with Bagnon', '保存的装备、背包和角色，配合 Bagnon', 'rec'],
  ['inv_misc_bag_09', 'Bagnon', CF + 'bagnon', 'Bag window used with BagBrother', '与 BagBrother 一起使用的背包界面', 'rec'],
  ['inv_misc_head_dragon_black', 'DungeonsForever', CF + 'dungeonsforever', 'Forever item levels, recipes and rotations', 'Forever 装等、配方和输出手法', 'opt'],
  ['inv_misc_pocketwatch_01', 'Nova Instance Tracker', CF + 'nova-instance-tracker', 'Instance visits and durations', '副本次数和用时', 'opt'],
  ['inv_box_02', 'AtlasLootClassic Continued', CF + 'atlasloot-continued', 'Raid loot and boss names', '团本掉落和首领名称', 'opt'],
  ['inv_misc_key_03', 'Attune', CF + 'attune', 'Attunement steps', '进本资格步骤', 'opt'],
  ['ability_hunter_beasttaming', 'Tamed', CF + 'tamed', 'Hunter pet abilities', '猎人宠物技能', 'opt'],
]

const englishAppNames = {chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', grok: 'Grok', perplexity: 'Perplexity', lechat: 'Le Chat by Mistral'}
const englishAppIds = Object.keys(englishAppNames)
const englishAssistants = new Intl.ListFormat('en', {type: 'disjunction'}).format(Object.values(englishAppNames))

const en = {
  lang: 'en', path: '/', other: {path: '/zh', label: '中文', lang: 'zh-CN'},
  title: 'ForeverLink: ask your AI assistant about your WoW Forever character',
  description: `Ask ${englishAssistants} about your WoW Forever character’s gear, bags, gold, quests and raid prep. Read-only, near-live and free.`,
  nav: [['/guide', 'Guide'], ['#hosting', 'Self-host'], ['#addons', 'Addons'], ['#faq', 'FAQ']],
  navCta: 'Connect',
  guideLink: ['/guide', 'Follow the picture guide'],
  h1: ['<span class="wf">WoW Forever</span>', 'Your character, in your AI'],
  lead: 'Ask ChatGPT, Claude or Gemini to review boss fights, suggest gear upgrades, or help with gold and quests using your own WoW Forever character data.',
  quickStart: ['Install the helper', 'Add ForeverLink in your AI', 'Approve on your computer'],
  stage: {
    line: 'Level 60 Hunter', sync: 'Synced 28 s ago', sample: 'Sample data', topics: 'Example questions',
    demos: [
      ['fight', 'My fight', 'How did my last boss fight go?', 'ForeverLink · boss fight review · read-only',
        '<strong>Onyxia defeated in 3:42.</strong> Next pull, stay on her flank to avoid Flame Breath and keep shooting through the final stretch.',
        [['ability_marksmanship', 'Personal DPS', '568', ''], ['ability_hunter_quickshot', 'Cast uptime', '74%', ''], ['spell_fire_fire', '1 death at 2:58', 'Flame Breath', 'fix']]],
      ['raid', 'Raid', 'How did my raid do on the last boss?', 'ForeverLink · raid review · read-only',
        '<strong>Onyxia defeated in 3:42 at 5,280 raid DPS.</strong> Demohunter died to Flame Breath at 2:58. Tankmate died to a melee hit at 3:33. Ask for an anonymous review to share.',
        [['spell_frost_frostbolt02', 'Top damage', 'Frostcaster · 812 DPS', ''], ['spell_holy_heal', 'Top healing', 'Healbot · 604 HPS', '']]],
      ['ready', 'Readiness', 'Am I ready for Onyxia’s Lair?', 'ForeverLink · raid readiness · read-only',
        '<strong>You can enter.</strong> Improve your fire resistance before the pull.',
        [['spell_fire_firearmor', 'Fire resistance', '0', 'fix'], ['inv_misc_key_03', 'Attunement', 'Done', ''], ['inv_jewelry_amulet_03', 'Drakefire Amulet', 'In bags', '']]],
      ['auction', 'Auctions', 'What should I list at the auction house?', 'ForeverLink · auctions · read-only',
        '<strong>Start with Heavy Leather.</strong> Your last four stacks sold within a day. Check tomorrow before listing more.',
        [['inv_misc_leatherscrap_07', 'Post now', '5 stacks of 20', ''], ['inv_misc_coin_02', 'Ask per stack', '2 gold', '']]],
    ],
  },
  feats: [['Boss fight reviews', 'Your own and your group’s boss fights from the last 14 days.'], ['Read-only', 'It can’t change your character or play the game.'], ['Near-live', 'Your AI fetches the latest when you ask.'], ['Your own character', 'Gear, bags, quests, gold, auctions.']],
  download: {
    guide: 'Setup guide', windows: 'Download for Windows', mac: 'Download for macOS',
    alternate: {windows: 'Windows instead?', mac: 'macOS instead?'},
    note: 'Install on the Windows PC or Mac you play on.',
    open: 'Open ForeverLinkSetup.exe',
    smartScreen: 'If Windows shows “Windows protected your PC,” choose <strong>More info</strong> → <strong>Run anyway</strong>.',
    smartScreenAlt: 'Windows SmartScreen shows the More info and Run anyway controls.',
    paste: 'Paste in Terminal', pasteNext: 'Paste in Terminal and press Return.',
    restart: 'After setup, fully quit and reopen WoW.',
    choose: 'Choose your AI', again: 'Download again',
  },
  appNames: englishAppNames,
  answersTitle: 'Ask anything about your character',
  answers: [
    ['ability_marksmanship', 'Boss fight review', 'How did my last boss fight go?'],
    ['spell_holy_rune', 'Raid review', 'How did my raid do on the last boss?'],
    ['inv_chest_plate04', 'Gear', 'What are my best upgrades, and where do I get them?'],
    ['inv_misc_coin_01', 'Gold', 'Where did I earn the most gold per hour this week?'],
    ['inv_scroll_03', 'Quests and attunements', 'Which quests can I turn in now, and what’s next?'],
    ['inv_misc_head_dragon_01', 'Raid readiness', 'Am I ready for Onyxia’s Lair tonight?'],
    ['trade_engraving', 'Professions', 'What should I craft and sell this week?'],
    ['inv_misc_coin_02', 'Auctions', 'Should I relist or undercut any of my auctions?'],
  ],
  connectTitle: 'Connect your assistant',
  install: {
    title: 'Install the helper',
    windows: 'Download ForeverLinkSetup.exe and open it.',
    mac: 'Paste this command in Terminal and press Return.',
  },
  armory: ['Armory, no install', 'Public profile, after you log out', [
    ['spell_holy_mindvision', 'Add ForeverLink', 'Add it to your assistant below.'],
    ['inv_misc_spyglass_02', 'Choose the Armory', '<strong>No addon? Use your Armory character</strong>'],
    ['inv_misc_book_11', 'Find your character', 'Name and surname, then <strong>Allow read access</strong>. Ask “Which of my gear has no enchant?”'],
  ], ['Gear', 'Talents', 'Stats', 'Professions']],
  addon: ['With the addon', 'Your whole character, near-live'],
  assistantTitle: 'Add ForeverLink to your AI',
  urlLabel: 'Server URL',
  open: name => `Open ${name}`,
  fallback: {
    chatgpt: 'No upload option? Use <strong>Add custom MCP server</strong> with the server URL and <strong>OAuth</strong>.',
    claude: claudeFallback('en', MCP_URL),
  },
  apps: {
    chatgpt: [
      '<a href="/download/plugin">Download ForeverLink-plugin.zip</a>, then <strong>Plugins</strong> → <strong>Add</strong> → <strong>Upload plugin archive</strong>.',
      '<strong>Install</strong>, then <strong>Connect</strong>. In a new chat, use <code>@ForeverLink</code>.',
    ],
    claude: claudeSteps('en'),
    ...remoteAssistantSteps.en,
  },
  hosting: {
    title: 'Hosted, self-hosted or local',
    cloud: 'Use ChatGPT, Claude or another remote assistant without running a server. Free, with no hosting setup.',
    cloudAction: 'Connect to ForeverLink Cloud',
    privacy: ['Only your latest snapshot is stored. It’s deleted 90 days after your last upload.', 'Privacy policy'],
    self: 'Self-host on Cloudflare',
    selfLead: 'For remote assistants using your own Cloudflare account. Workers Free works, and the character snapshot stays in your account.',
    sourceGuide: 'Set up the source and addon',
    selfSetup: 'Enable a <code>workers.dev</code> subdomain in Workers &amp; Pages if needed.',
    selfConnect: 'Add the printed <code>/mcp</code> URL to your AI with OAuth and dynamic client registration. Enter <code>owner_token</code> from your private <code>forever.config.json</code> on your Worker’s consent page.',
    selfUpload: 'Send your first snapshot and enable uploads at sign-in.',
    selfAction: 'Self-hosting in the README',
    local: 'Local only',
    localLead: 'For Claude Desktop, Claude Code, Codex or Cursor on your computer. The server uses stdio and uploads no character snapshots.',
    localSetup: 'Use absolute paths in this Claude Desktop or Cursor config.',
    localAction: 'Local setup and CLI commands',
  },
  howTitle: 'Near-live, read-only, yours',
  flow: [
    ['inv_misc_rune_01', 'WoW Forever', 'The addon records your own character as you play.'],
    ['inv_gizmo_02', 'Your computer', 'The companion reads what the game writes, within seconds. Saved data follows /reload or logout.'],
    ['inv_misc_lockbox_1', 'ForeverLink Cloud', 'Keeps only your latest snapshot, on Cloudflare.'],
    ['spell_holy_mindvision', 'Your assistant', 'Asks it through 8 read-only tools.'],
  ],
  never: ['Never reads game memory', 'Never presses keys', 'Never trades or posts auctions', 'Only your own group is kept'],
  addonsTitle: 'Addons that sharpen the answers',
  addonsLead: 'ForeverLink is the only one you need. The others add quest chains, prices and your gold ledger.',
  required: 'Required', more: 'More addons',
  forever: 'Records your own character as you play and never acts in game.',
  commands: [['/flk', 'status'], ['/flk sync', 'send again'], ['/flk probe', 'test logs'], ['/flk guide', 'setup guide']],
  guide: [`${REPO}/blob/main/docs/ADDON-GUIDE.md`, 'Addon guide'],
  footerNav: [[`${CLOUD}/privacy`, 'Privacy'], [`${CLOUD}/terms`, 'Terms'], [`${CLOUD}/support`, 'Support'], [REPO, 'GitHub']],
  footer: 'Unofficial fan project by Just Joe Technologies Inc., not affiliated with or endorsed by Blizzard Entertainment.',
  faqTitle: 'Questions',
  faq: [
    ['What is ForeverLink?', 'ForeverLink is a free, open-source MCP server that lets an AI assistant read your own WoW Forever character’s gear, bags, gold, quests, professions, auctions and raid readiness. It is read-only.'],
    ['Which AI assistants work with it?', `Connect ${englishAssistants} at ${MCP_URL}. Any other assistant with remote MCP and OAuth support can use the same URL.`],
    ['How fresh is the data?', 'Near-live. With the addon, most changes such as gear, bags, gold and quest progress reach your computer in 1 to 3 seconds, and when your AI asks, ForeverLink Cloud fetches the latest from your computer within a few seconds. If that connection is blocked, it answers with the last upload, says how old it is, while the helper uploads changes at the interval set by the service. Saved data such as completed quests and the gold ledger follows within 5 minutes of /reload or logout. The Armory updates after you log out.'],
    ['Do I need an addon?', 'For bags, quests, gold and near-live data, yes: install the ForeverLink addon and the companion. Without the addon, the Armory gives gear, talents, stats and professions.'],
    ['Why install a program for an addon? Is it safe?', 'Addons cannot reach the internet, so a small helper on your computer passes your character on, the same way WeakAuras Companion, the Raider.IO client and the Warcraft Logs uploader work. It is open source and read-only: it reads the log and SavedVariables files the game writes, never game memory, and never sends keys. Every release publishes SHA-256 checksums and GitHub build provenance, and the Mac command checks the checksum before it runs anything. Windows shows a SmartScreen warning because the file is not paid-signed. <a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/WINDOWS.md">Windows details</a> · <a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/MACOS.md">Mac details</a>, including how to verify and uninstall.'],
    ['I play several characters. Which one does it read?', 'One approval covers the characters in the selected WoW account. Your assistant reads the one you played last, so log in to the character you want to ask about.'],
    ['Can it do anything in game?', 'No. All 8 tools are read-only. ForeverLink never reads game memory, automates input, trades or posts auctions, and keeps other players only for your own group in boss encounters: names and combat numbers, in your account, for 14 days, never public.'],
    ['Where is my data stored?', 'On ForeverLink Cloud, on Cloudflare, deleted 90 days after your last upload. You can also self-host on your own Cloudflare account or run everything on your computer.'],
    ['Does it cost anything?', 'No. ForeverLink Cloud is free and the code is MIT licensed.'],
    ['Is ForeverLink official?', 'No. It is an unofficial fan project by Just Joe Technologies Inc., not affiliated with or endorsed by Blizzard Entertainment.'],
  ],
}

const zh = {
  lang: 'zh-CN', path: '/zh', other: {path: '/', label: 'EN', lang: 'en'},
  title: 'ForeverLink：让 AI 助手读懂你的《魔兽世界：无限》角色',
  description: '让 ChatGPT、Claude、WorkBuddy、豆包、千问办公、Kimi 工作直接读懂你的《魔兽世界：无限》角色：装备、背包、金币、任务、团本准备。只读，近实时，免费。',
  nav: [['/zh/guide', '教程'], ['#hosting', '自部署'], ['#addons', '插件'], ['#faq', '问答']],
  navCta: '连接',
  guideLink: ['/zh/guide', '查看图文教程'],
  h1: ['<span class="wf">魔兽世界：无限</span>', '让 AI 读懂你的角色'],
  lead: '让豆包、Kimi、ChatGPT 或 Claude 根据你的《魔兽世界：无限》角色记录复盘首领战、推荐装备，或帮你规划刷金和任务。',
  quickStart: ['安装助手', '在 AI 里添加 ForeverLink', '在电脑上批准'],
  stage: {
    line: '60 级猎人', sync: '28 秒前同步', sample: '演示数据', topics: '示例问题',
    demos: [
      ['fight', '个人复盘', '我上一场首领战打得怎么样？', 'ForeverLink · 首领战复盘 · 只读',
        '<strong>用时 3 分 42 秒，击败奥妮克希亚。</strong> 下次站在龙的侧面躲开烈焰吐息，最后阶段也能继续输出。',
        [['ability_marksmanship', '个人秒伤', '568', ''], ['ability_hunter_quickshot', '输出活跃时间', '74%', ''], ['spell_fire_fire', '2:58 阵亡', '烈焰吐息', 'fix']]],
      ['raid', '团队复盘', '上一个首领我们团打得怎么样？', 'ForeverLink · 团队复盘 · 只读',
        '<strong>我们用 3 分 42 秒击败奥妮克希亚，团队秒伤 5,280。</strong> Demohunter 在 2:58 死于烈焰吐息，Tankmate 在 3:33 被近战攻击击倒。想发给别人，可以请 AI 匿名整理。',
        [['spell_frost_frostbolt02', '输出最高', 'Frostcaster · 812 秒伤', ''], ['spell_holy_heal', '治疗最高', 'Healbot · 604 秒疗', '']]],
      ['ready', '团本准备', '我能去奥妮克希亚的巢穴了吗？', 'ForeverLink · 团本准备 · 只读',
        '<strong>已经可以进本。</strong> 开打前先补一点火抗。',
        [['spell_fire_firearmor', '火焰抗性', '0', 'fix'], ['inv_misc_key_03', '进本资格', '已完成', ''], ['inv_jewelry_amulet_03', '龙火护符', '在背包', '']]],
      ['auction', '拍卖行', '现在挂什么到拍卖行比较好？', 'ForeverLink · 拍卖行 · 只读',
        '<strong>先挂重皮。</strong> 你上次挂的四组一天内就卖完了。明天看看卖了多少，再决定要不要补货。',
        [['inv_misc_leatherscrap_07', '建议先挂', '5 组，每组 20 张', ''], ['inv_misc_coin_02', '每组挂价', '2 金', '']]],
    ],
  },
  feats: [['首领战复盘', '查看近 14 天的个人和团队战斗记录。'], ['只读', '不会改动角色，也不会替你操作。'], ['近实时', '你一问，AI 就去查最新数据。'], ['你的角色', '装备、背包、任务、金币和拍卖。']],
  download: {
    guide: '查看安装教程', guideLink: '安装教程', windows: '下载 Windows 版', mac: '下载 macOS 版',
    alternate: {windows: '用 Windows？', mac: '用 Mac？'},
    note: '请在玩游戏的 Windows 电脑或 Mac 上安装。',
    open: '打开 ForeverLinkSetup.exe',
    smartScreen: '如果出现蓝色的「Windows 已保护你的电脑」提示，点<strong>「更多信息」</strong> → <strong>「仍要运行」</strong>。',
    smartScreenAlt: 'Windows 安全提示中的「更多信息」和「仍要运行」按钮。',
    paste: '粘贴到「终端」运行', pasteNext: '粘贴到「终端」，然后按回车。',
    restart: '装好后完全退出游戏，再重新打开。',
    choose: '选择你的 AI', again: '重新下载',
  },
  appNames: {chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', grok: 'Grok', perplexity: 'Perplexity', lechat: 'Le Chat by Mistral', workbuddy: 'WorkBuddy', doubao: '豆包', qwen: '千问办公', kimi: 'Kimi 工作'},
  answersTitle: '关于你的角色，直接问',
  answers: [
    ['ability_marksmanship', '首领战复盘', '我上一场首领战打得怎么样？'],
    ['spell_holy_rune', '团队复盘', '上一个首领我们团打得怎么样？'],
    ['inv_chest_plate04', '装备', '现在最值得换的装备是什么，去哪拿？'],
    ['inv_misc_coin_01', '金币', '这周在哪刷金每小时最多？'],
    ['inv_scroll_03', '任务和开门', '哪些任务现在能交，接下来做什么？'],
    ['inv_misc_head_dragon_01', '团本准备', '今晚打奥妮克希亚，我还差什么？'],
    ['trade_engraving', '专业技能', '用我会的配方，这周做什么卖最赚？'],
    ['inv_misc_coin_02', '拍卖行', '我挂的拍卖要不要压价或重新上架？'],
  ],
  connectTitle: '接进你的 AI 助手',
  install: {
    title: '安装助手',
    windows: '下载并双击 ForeverLinkSetup.exe。',
    mac: '在「终端」粘贴这行命令并回车。',
  },
  armory: ['英雄榜，免安装', '公开资料，下线后更新', [
    ['spell_holy_mindvision', '添加 ForeverLink', '在下面把它加到 AI 助手。'],
    ['inv_misc_spyglass_02', '选英雄榜', '<strong>没装插件？使用英雄榜角色</strong>'],
    ['inv_misc_book_11', '找到角色', '输入名字和姓氏，再点<strong>「允许读取」</strong>。试着问「我哪几件装备没附魔？」'],
  ], ['装备', '天赋', '属性', '专业技能']],
  addon: ['装插件', '完整角色，近实时'],
  assistantTitle: '在 AI 里添加 ForeverLink',
  urlLabel: '服务器地址',
  open: name => `打开 ${name}`,
  fallback: {
    chatgpt: '没有上传选项？改用 <strong>Add custom MCP server</strong>，填服务器地址，认证选 <strong>OAuth</strong>。',
    claude: claudeFallback('zh', MCP_URL),
  },
  apps: {
    chatgpt: [
      '<a href="/download/plugin">下载 ForeverLink-plugin.zip</a>，再打开 <strong>Plugins</strong> → <strong>Add</strong> → <strong>Upload plugin archive</strong>。',
      '点 <strong>Install</strong>，再点 <strong>Connect</strong>。新开对话时输入 <code>@ForeverLink</code>。',
    ],
    claude: claudeSteps('zh'),
    ...remoteAssistantSteps.zh,
    workbuddy: [
      '「专家·技能·连接器」→「自定义连接器」→「添加 MCP」，粘贴后「保存」：' + copyValue('zh', 'json', workbuddyConfig, 'pre'),
      '点「信任」，再点「连接」。授权完成后，连接器会亮绿点。',
    ],
    doubao: [
      '「插件·技能·伙伴」→「添加」→「新建自定义连接器」。',
      `名称 ${copyValue('zh', 'name', 'ForeverLink')}，传输类型 HTTP，粘贴服务器地址，「保存」。`,
      '点「去授权」打开 ForeverLink 授权页。授权后，在「工作」模式里提问。',
    ],
    qwen: [
      '「扩展」→「连接器」→「添加」→「手动填写配置」。',
      `类型 Streamable HTTP，名称 ${copyValue('zh', 'name', 'foreverlink')}，粘贴服务器地址，「添加」。`,
      '完成下方的授权步骤后，在「已安装 → 自定义」里打开 <code>foreverlink</code> 的开关。',
    ],
    kimi: [
      '在 Kimi 工作新建任务，输入 <code>/plugin</code>，选「创建插件」。',
      '发送：' + copyValue('zh', 'kimi', kimiMessage, 'pre'),
      '「插件」→「个人」→ ForeverLink →「安装」发起连接。授权后跳到 <code>127.0.0.1</code> 是正常的。',
    ],
  },
  hosting: {
    title: '托管、自部署或纯本地',
    cloud: '适合用 ChatGPT、Claude、豆包等远程助手的玩家。免费，无需自己搭服务器。',
    cloudAction: '连接 ForeverLink Cloud',
    privacy: ['只保留最新一份角色快照，最后一次上传 90 天后删除。', '隐私政策'],
    self: '部署到自己的 Cloudflare',
    selfLead: '适合想用远程助手、又想自己托管的玩家。Workers 免费版即可，角色快照存在你自己的账号里。',
    sourceGuide: '准备源码并安装游戏插件',
    selfSetup: '如果没有 <code>workers.dev</code> 子域名，先到 Workers &amp; Pages 启用。',
    selfConnect: '用命令输出的 <code>/mcp</code> 地址在 AI 里添加连接器，选择支持动态客户端注册的 OAuth。在自己 Worker 的授权页填入私有 <code>forever.config.json</code> 中的 <code>owner_token</code>。',
    selfUpload: '上传第一份角色快照，并设置登录电脑后自动上传。',
    selfAction: '查看 README 自部署步骤',
    local: '纯本地',
    localLead: '适合在本机使用 Claude Desktop、Claude Code、Codex 或 Cursor 的玩家。通过 stdio 连接，助手不上传角色快照。',
    localSetup: 'Claude Desktop 或 Cursor 的这段配置需要填绝对路径。',
    localAction: '查看本地配置和命令',
  },
  howTitle: '近实时、只读，数据归你',
  flow: [
    ['inv_misc_rune_01', '魔兽世界：无限', '插件在你玩的时候，记下你自己角色的变化。'],
    ['inv_gizmo_02', '你的电脑', '助手几秒内读到游戏写出的记录；存档类数据在 /reload 或下线后跟上。'],
    ['inv_misc_lockbox_1', 'ForeverLink Cloud', '在 Cloudflare 上只保留你最新的一份数据。'],
    ['spell_holy_mindvision', '你的 AI 助手', '通过 8 个只读工具，按你的问题去查。'],
  ],
  never: ['不读游戏内存', '不模拟按键', '不交易、不上架拍卖', '只保留自己队伍'],
  addonsTitle: '搭配插件，问得更细',
  addonsLead: '必装的只有 ForeverLink。其他插件按需装，补上任务链、拍卖行价格和金币账本。',
  required: '必装', more: '更多插件',
  forever: '只记录你自己的角色，从不在游戏里做任何操作。',
  commands: [['/flk', '状态'], ['/flk sync', '重新发送'], ['/flk probe', '测试日志'], ['/flk guide', '新手教程']],
  guide: [`${REPO}/blob/main/docs/ADDON-GUIDE.zh-CN.md`, '插件使用指南'],
  footerNav: [['/zh/privacy', '隐私政策'], ['/zh/terms', '服务条款'], ['/zh/support', '帮助'], [REPO, 'GitHub']],
  footer: 'Just Joe Technologies Inc. 的非官方玩家项目，与暴雪娱乐无关，也未获其认可。',
  faqTitle: '常见问题',
  faq: [
    ['ForeverLink 是什么？', 'ForeverLink 是一个免费、开源的 MCP 服务器，让 ChatGPT、Claude、WorkBuddy、豆包、千问办公、Kimi 工作等 AI 助手读取你自己的《魔兽世界：无限》角色：装备、背包、金币、任务、专业技能、拍卖行和团本准备。它是只读的。'],
    ['支持哪些 AI 助手？', `ChatGPT、Claude、WorkBuddy、豆包、千问办公和 Kimi 工作通过服务器地址 ${MCP_URL} 连接。Claude Desktop、Claude Code、Codex、Gemini CLI、Cursor 等 MCP 客户端也可以在本机运行。`],
    ['数据多久更新一次？', '近实时。装了插件后，装备、背包、金币、任务进度等大多数变化 1 到 3 秒就到你的电脑；AI 提问时，ForeverLink Cloud 会在几秒内从你的电脑拉取最新数据。网络拦了这条连接时，先用上次上传的数据回答并注明数据时间，助手按服务设定的间隔补传有变化的记录。完成的任务、金币账本这类存档数据，在 /reload 或下线后 5 分钟内更新。英雄榜要等你下线后才更新。'],
    ['一定要装插件吗？', '想看背包、任务、金币和近实时数据，需要装 ForeverLink 插件和电脑上的助手。不装插件，用英雄榜也能读到装备、天赋、属性和专业技能。'],
    ['为什么一个插件还要装程序？安全吗？', '游戏插件不能联网，要靠电脑上的小助手把角色交给 AI。WeakAuras Companion、Raider.IO 客户端、Warcraft Logs 上传器也都是这样。小助手开源、只读：只读游戏自己写到硬盘的日志和 SavedVariables 文件，不读游戏内存，不模拟按键。每个版本都公布 SHA-256 校验值和 GitHub 构建来源证明，Mac 命令会先校验文件再运行。Windows 弹出 SmartScreen 提示是因为没有买付费签名。<a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/WINDOWS.md">Windows 说明</a> · <a href="https://github.com/hubeiqiao/foreverlink/blob/main/docs/MACOS.md">Mac 说明</a>，包括怎么校验和卸载。'],
    ['我有好几个角色，它读哪个？', '授权涵盖所选魔兽账号中的角色。AI 读的是你最近登录的那个角色，想问哪个就先登录哪个。'],
    ['它会在游戏里做操作吗？', '不会。8 个工具全部只读。ForeverLink 不读取游戏内存，不模拟按键，不交易，不上架拍卖，只在首领战中保留你自己队伍成员的名字和战斗数据，存在你的账号里 14 天，从不公开。'],
    ['数据存在哪里？', '用 ForeverLink Cloud 时存在 Cloudflare 上，最后一次上传 90 天后删除。你也可以部署到自己的 Cloudflare 账号，或者完全在本机运行。'],
    ['要花钱吗？', '不用。ForeverLink Cloud 免费，代码采用 MIT 许可证开源。'],
    ['ForeverLink 是官方的吗？', '不是。它是 Just Joe Technologies Inc. 的非官方玩家项目，与暴雪娱乐无关，也未获其认可。'],
  ],
}

const ld = t => {
  const org = {'@type': 'Organization', '@id': `${SITE}/#org`, name: 'Just Joe Technologies Inc.', url: SITE}
  const graph = [org,
    {'@type': 'WebSite', '@id': `${SITE}/#website`, name: 'ForeverLink', url: `${SITE}/`, inLanguage: ['en', 'zh-CN'], publisher: {'@id': `${SITE}/#org`}},
    {'@type': 'SoftwareApplication', '@id': `${SITE}/#app`, name: 'ForeverLink', url: `${SITE}${t.path}`, description: t.description,
      applicationCategory: 'GameApplication', applicationSubCategory: 'MCP server', operatingSystem: 'Windows, macOS, Linux',
      offers: {'@type': 'Offer', price: '0', priceCurrency: 'USD'}, license: `${REPO}/blob/main/LICENSE`, inLanguage: t.lang,
      image: `${SITE}/hero.jpg`, publisher: {'@id': `${SITE}/#org`},
      sameAs: [REPO, ADDON.curseforge, 'https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink'],
      featureList: t.answers.map(([, label]) => label)},
    {'@type': 'FAQPage', '@id': `${SITE}${t.path}#faq`, inLanguage: t.lang,
      mainEntity: t.faq.map(([q, a]) => ({'@type': 'Question', name: q, acceptedAnswer: {'@type': 'Answer', text: a}}))},
  ]
  return JSON.stringify({'@context': 'https://schema.org', '@graph': graph}).replaceAll('<', '\\u003c')
}

export function page(t, body, {path, alternates = true, copy = false, download = false} = {}) {
  const enPath = t.lang === 'en' ? path : t.other.path
  const zhPath = t.lang === 'en' ? t.other.path : path
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<meta name="description" content="${t.description}">
<meta name="theme-color" content="#0c0a08">
<link rel="canonical" href="${SITE}${path}">
${alternates ? `<link rel="alternate" hreflang="en" href="${SITE}${enPath}">
<link rel="alternate" hreflang="zh-CN" href="${SITE}${zhPath}">
<link rel="alternate" hreflang="x-default" href="${SITE}${enPath}">
` : ''}<link rel="icon" href="${CLOUD}/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="${CLOUD}/apple-touch-icon.png">
<link rel="preload" href="/fonts/cinzel.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/cinzel-decorative.woff2" as="font" type="font/woff2" crossorigin>
<meta property="og:type" content="website">
<meta property="og:title" content="${t.title}">
<meta property="og:description" content="${t.description}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/hero.jpg">
<meta property="og:image:width" content="1280">
<meta property="og:image:height" content="640">
<meta property="og:image:alt" content="ForeverLink">
<meta property="og:site_name" content="ForeverLink">
<meta property="og:locale" content="${t.lang === 'en' ? 'en_US' : 'zh_CN'}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t.title}">
<meta name="twitter:description" content="${t.description}">
<meta name="twitter:image" content="${SITE}/hero.jpg">
<link rel="alternate" type="text/markdown" title="llms.txt" href="${SITE}/llms.txt">
${t.faq ? `<script type="application/ld+json">${ld(t)}</script>\n` : ''}
<style>${css(t.lang === 'en' ? englishAppIds : Object.keys(APPS))}</style>
</head>
<body>
<header class="top"><div class="wrap">
  <a class="brand" href="${t.path}"><img src="${ICON}" alt="" width="26" height="26">ForeverLink</a>
  <nav>${t.nav.map(([href, label]) => `<a class="${href === '#hosting' ? 'nav-hosting' : 'hide'}" href="${href.startsWith('#') ? t.path + href : href}">${label}</a>`).join('')}<a href="${t.other.path}" hreflang="${t.other.lang}" lang="${t.other.lang}">${t.other.label}</a>${t.navCta ? `<a class="pill" href="${t.path}#connect">${t.navCta}</a>` : ''}</nav>
</div></header>
${body}
<footer><div class="wrap">
  <nav>${t.footerNav.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</nav>
  <a class="glama" href="https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink"><img src="https://glama.ai/mcp/connectors/io.github.hubeiqiao/foreverlink/badges/score.svg" alt="ForeverLink MCP connector on Glama" height="20" loading="lazy"></a>
  <p>${t.footer}</p>
</div></footer>
${copy ? `<script>${copyScript}</script>\n` : ''}${download ? `<script>${downloadScript}</script>\n` : ''}</body>
</html>
`
}

const steps = list => `<ol>${list.map(item => `<li>${item}</li>`).join('')}</ol>`
const addonRow = t => ([icon, name, link, unlockEn, unlockZh]) =>
  `<a class="addon" href="${link}" rel="noopener">${tile(icon)}<div><b>${name}</b><p>${t.lang === 'en' ? unlockEn : unlockZh}</p></div><i class="go">↗</i></a>`

const localConfig = `{
  "mcpServers": {
    "forever": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/forever/server/local-mcp.mjs"]
    }
  }
}`
const sourceCommands = `git clone ${REPO}.git && cd foreverlink\nnpm ci`
const deployCommands = `${sourceCommands}\nnpm run deploy -- --self-host`
const uploadCommands = 'python3 companion/companion.py --once\npython3 companion/launch_agent.py --install'

function hosting(t, lang) {
  const h = t.hosting
  const readme = lang === 'en' ? REPO : REPO + '/blob/main/README.zh-CN.md'
  const anchors = lang === 'en'
    ? {quick: '#quick-start', self: '#self-hosted-cloudflare-setup', local: '#local-client-setup'}
    : {quick: '#快速开始', self: '#自托管-cloudflare-设置', local: '#本地客户端设置'}
  const sourceGuide = `<a href="${readme}${anchors.quick}">${h.sourceGuide}</a>`
  const requirements = lang === 'en' ? `${sourceGuide} with Node.js 22.12+ and Python 3.10+.` : `用 Node.js 22.12+ 和 Python 3.10+ ${sourceGuide}。`
  return `<section id="hosting"><div class="wrap">
  <h2 class="head">${h.title}</h2>
  <div class="host-options" id="data">
    <article class="host-card hosted">
      <h3>ForeverLink Cloud</h3><p>${h.cloud}</p>
      <a class="btn gold" href="#connect">${h.cloudAction}</a>
      <div class="privacy"><p>${h.privacy[0]}</p><a href="${lang === 'en' ? CLOUD + '/privacy' : '/zh/privacy'}">${h.privacy[1]} →</a></div>
    </article>
    <article class="host-card">
      <h3>${h.self}</h3><p>${h.selfLead}</p>
      <p>${requirements} ${h.selfSetup}</p>
      ${copyValue(lang, 'deploy', deployCommands, 'scroll-pre')}
      <p>${h.selfConnect}</p>
      <p>${h.selfUpload}</p>
      ${copyValue(lang, 'upload', uploadCommands, 'scroll-pre')}
      <a class="host-link" href="${readme}${anchors.self}">${h.selfAction} →</a>
    </article>
    <article class="host-card">
      <h3>${h.local}</h3><p>${h.localLead}</p>
      <p>${requirements}</p>
      ${copyValue(lang, 'source', sourceCommands, 'scroll-pre')}
      <p>${h.localSetup}</p>
      ${copyValue(lang, 'stdio', localConfig, 'scroll-pre')}
      <a class="host-link" href="${readme}${anchors.local}">${h.localAction} →</a>
    </article>
  </div>
</div></section>`
}

const windowsGlyph = svgLogo('M2 2h9.4v9.4H2zM12.6 2H22v9.4h-9.4zM2 12.6h9.4V22H2zM12.6 12.6H22V22h-9.4z')
const macGlyph = svgLogo('M17.05 12.3c.03-2.07 1.69-3.08 1.77-3.13-.97-1.42-2.47-1.61-3-1.63-1.26-.13-2.47.75-3.11.75-.65 0-1.64-.74-2.7-.71-1.36.02-2.63.8-3.33 2.01-1.44 2.5-.37 6.18 1.03 8.21.7 1 1.52 2.12 2.59 2.08 1.05-.04 1.45-.68 2.72-.68 1.26 0 1.62.68 2.73.65 1.13-.02 1.85-1.02 2.54-2.03.8-1.16 1.13-2.3 1.15-2.36-.03-.01-2.36-.9-2.39-3.16zM15 6.2c.58-.7.97-1.67.86-2.65-.84.04-1.88.57-2.5 1.26-.54.6-1.02 1.57-.89 2.5.96.07 1.95-.48 2.53-1.11z')
const lineGlyph = path => `<svg class="logo-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
const guideGlyph = lineGlyph('M12 6v14m0-14C9 4 6 3.5 3 5v14c3-1.5 6-1 9 1m0-14c3-2 6-2.5 9-1v14c-3-1.5-6-1-9 1')
const setupGlyphs = [
  lineGlyph('M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5'),
  lineGlyph('M10 7H6a5 5 0 0 0 0 10h4m4-10h4a5 5 0 0 1 0 10h-4m-6-5h8'),
  lineGlyph('M12 22s8-3 8-10V6l-8-3-8 3v6c0 7 8 10 8 10zm-3-10 2 2 4-4'),
]

function heroActions(download, guide, lang) {
  const choose = style => `<a class="btn ${style} choose-ai" href="#connect">${download.choose}<span class="arrow" aria-hidden="true">→</span></a>`
  return `<div class="hero-actions">
    <div class="download-start">
      <a class="btn gold download-primary" href="${guide}">${guideGlyph}<span>${download.guide}</span></a>
      <div class="mac-command" id="hero-mac" hidden>
        ${copyValue(lang, 'mac', macCommand, 'scroll-pre')}
        <p class="mac-hint" data-next="${download.pasteNext}">${download.paste}</p>
        <div class="mac-next" hidden><p>${download.restart}</p>${choose('ghost')}</div>
      </div>
      <p class="download-note">${download.note}</p>
      <div class="download-links" hidden>
        <a href="/download/windows" data-download-os="windows" hidden>${download.alternate.windows}</a>
        <a href="${guide}?os=mac#install" data-download-os="mac" hidden>${download.alternate.mac}</a>
        <a href="${guide}">${download.guideLink ?? download.guide} <span aria-hidden="true">→</span></a>
      </div>
    </div>
    <div class="windows-next" inert>
      <h2 tabindex="-1">${download.open}</h2>
      <div class="windows-instructions">
        <div class="smartscreen-art"><img src="/guide/install-${lang}.webp" width="1024" height="512" alt="${download.smartScreenAlt}" loading="lazy"></div>
        <div><p>${download.smartScreen}</p><p>${download.restart}</p></div>
      </div>
      <div class="windows-actions">${choose('gold')}<a href="/download/windows">${download.again}</a></div>
    </div>
    <template data-os="windows">${windowsGlyph}<span>${download.windows}</span></template>
    <template data-os="mac">${macGlyph}<span>${download.mac}</span></template>
  </div>`
}

export function home(t, source = 'addon') {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const setupApps = lang === 'en' ? englishAppIds : ['doubao', 'qwen', 'kimi', 'chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'lechat', 'workbuddy']
  const heroApps = lang === 'en' ? englishAppIds.slice(0, 4) : ['chatgpt', 'claude', 'doubao', 'kimi']
  const guidePath = t.guideLink[0]
  const {download, stage} = t
  const [armoryTitle, armoryHint, armorySteps, armoryFeatures] = t.armory
  const body = `<main>
<section class="hero"><div class="drift" aria-hidden="true">${DRIFT.map(icon => `<span>${tile(icon, 'lg')}</span>`).join('')}</div><div class="wrap">
  <h1>${t.h1.map((line, i) => `<span class="line l${i + 1}">${line}</span>`).join(' ')}</h1>
  <p class="sub">${t.lead}</p>
  ${heroActions(download, guidePath, lang)}
  <div class="stage">
    <div class="sheet">
      <div class="who">${tile('classicon_hunter')}<div><b>Demohunter</b><span>${stage.line}</span></div></div>
      <ul class="slots">${SLOTS.map((icon, i) => `<li style="--i:${i}">${tile(icon, 'lg')}</li>`).join('')}</ul>
      <p class="sync"><i></i>${stage.sync}</p>
    </div>
    <div class="beam" aria-hidden="true"><i></i></div>
    <div class="chat pane">
      <div class="chat-top"><div class="chat-assistant" aria-hidden="true"><span class="rot">${heroApps.map(id => `<span class="assistant-name">${LOGOS[id] ?? ''}${t.appNames[id]}</span>`).join('')}</span></div><span class="sample">${stage.sample}</span></div>
      <div class="demos" role="group" aria-label="${stage.topics}">
        ${stage.demos.map(([id], i) => `<input class="sr" type="radio" name="demo" id="demo-${id}" aria-controls="demo-panel-${id}"${i ? '' : ' checked'}>`).join('')}
        <div class="tablist">${stage.demos.map(([id, label]) => `<label for="demo-${id}">${label}</label>`).join('')}</div>
        <div class="panels">${stage.demos.map(([id, , question, tool, answer, rows]) => `
          <div class="demo p-${id}" id="demo-panel-${id}">
            <div class="bubble">${question}</div>
            <span class="chip"><span aria-hidden="true">✓</span>${tool}</span>
            <p class="ans">${answer}</p>
            <ul class="mini">${rows.map(([icon, label, value, tone]) => `<li>${tile(icon, 'sm')}<span>${label}</span><b class="${tone}">${value}</b></li>`).join('')}</ul>
          </div>`).join('')}
        </div>
      </div>
    </div>
    <ul class="feats">${t.feats.map(([b, d]) => `<li><b>${b}</b><span>${d}</span></li>`).join('')}</ul>
  </div>
</div><div class="embers" aria-hidden="true">${'<i></i>'.repeat(14)}</div></section>

<section id="connect"><div class="wrap">
  <h2 class="head reveal">${t.connectTitle}</h2>
  <ol class="connect-steps">${t.quickStart.map((step, i) => `<li>${i ? '<span class="flow-arrow" aria-hidden="true">→</span>' : ''}<div>${setupGlyphs[i]}<span>${step}</span></div></li>`).join('')}</ol>
  <div class="source reveal" id="start">
    <input class="sr" type="radio" name="src" id="src-addon"${source === 'addon' ? ' checked' : ''}>
    <input class="sr" type="radio" name="src" id="src-armory"${source === 'armory' ? ' checked' : ''}>
    <div class="seg">
      <label for="src-addon"><b>${t.addon[0]}</b><span>${t.addon[1]}</span></label>
      <label for="src-armory"><b>${armoryTitle}</b><span>${armoryHint}</span></label>
    </div>
    <div class="route r-addon">
      <h3>${t.install.title}</h3>
      <div class="install-options">
        <div><b>Windows</b><p><a href="/download/windows">${t.install.windows}</a></p></div>
        <div><b>macOS</b><p>${t.install.mac}</p>${copyValue(lang, 'mac', macCommand, 'guide-code')}</div>
      </div>
      <a class="guide-entry" href="${guidePath}">${t.guideLink[1]} →</a>
    </div>
    <div class="route r-armory">
      <ol class="nodes">${armorySteps.map(([icon, name, detail]) => `<li>${tile(icon)}<div><b>${name}</b><p>${detail}</p></div></li>`).join('')}</ol>
      <ul class="gets">${armoryFeatures.map(feature => `<li>${feature}</li>`).join('')}</ul></div>
  </div>

  <div class="setup reveal">
    <h3>${t.assistantTitle}</h3>
    ${copyUrl(lang, t.urlLabel, MCP_URL)}
    <div class="tabs">
      ${setupApps.map((id, i) => `<input class="sr" type="radio" name="app" id="app-${id}"${i ? '' : ' checked'}>`).join('')}
      <div class="tablist">${setupApps.map(id => `<label for="app-${id}">${LOGOS[id] ?? ''}${t.appNames[id]}</label>`).join('')}</div>
      <div class="panels">${setupApps.map(id => `
        <div class="panel p-${id}"><div>${steps(t.apps[id])}${t.fallback[id] ? `<p class="fallback">${t.fallback[id]}</p>` : ''}</div><aside><a class="btn ghost" href="${appHref(id)}" rel="noopener">${LOGOS[id] ?? ''}${t.open(t.appNames[id])} ↗</a></aside></div>`).join('')}
      </div>
    </div>
    <p class="note">${otherAssistants[lang]}</p>
  </div>

  <div class="approval reveal">${approvalFlow(lang)}</div>
</div></section>

<section id="answers"><div class="wrap">
  <h2 class="head reveal">${t.answersTitle}</h2>
  <div class="ledger reveal">${t.answers.map(([icon, label, ask]) => `
    <div class="cell">${tile(icon)}<div><h3>${label}</h3><p>${ask}</p></div></div>`).join('')}
  </div>
</div></section>

${hosting(t, lang)}

<section id="how"><div class="wrap">
  <h2 class="head reveal">${t.howTitle}</h2>
  <div class="system reveal">
    <ol class="pipe">${t.flow.map(([icon, name, detail]) => `<li>${tile(icon, 'lg')}<div><b>${name}</b><p>${detail}</p></div></li>`).join('')}</ol>
    <ul class="never">${t.never.map(n => `<li>${n}</li>`).join('')}</ul>
  </div>
</div></section>

<section id="addons"><div class="wrap">
  <div class="head reveal"><h2>${t.addonsTitle}</h2><p>${t.addonsLead}</p></div>
  <div class="featured reveal">
    ${tile('inv_misc_rune_01', 'lg')}
    <div><h3>ForeverLink<span class="tag">${t.required}</span></h3><p>${t.forever}</p>
      <div class="cmds">${t.commands.map(([cmd, what]) => `<span><code>${cmd}</code>${what}</span>`).join('')}</div></div>
    <div class="links"><a href="${ADDON.curseforge}">CurseForge</a><a href="${ADDON.wago}">Wago</a><a href="${ADDON.wowi}">WoWInterface</a><a href="${t.guide[0]}">${t.guide[1]}</a></div>
  </div>
  <div class="addons reveal">${addons.filter(a => a[5] === 'rec').map(addonRow(t)).join('')}</div>
  <details class="more"><summary>${t.more}<span>${addons.filter(a => a[5] === 'opt').map(a => a[1]).join(' · ')}</span></summary>
    <div class="addons">${addons.filter(a => a[5] === 'opt').map(addonRow(t)).join('')}</div></details>
</div></section>

<section id="faq"><div class="wrap narrow">
  <h2 class="head reveal">${t.faqTitle}</h2>
  <div class="faq">${t.faq.map(([q, a], i) => `
    <details class="reveal"${i ? '' : ' open'}><summary>${q}</summary><p>${a}</p></details>`).join('')}
  </div>
  <p class="note">${feedback[t.lang === 'en' ? 'en' : 'zh']}</p>
</div></section>
</main>`
  return page(t, body, {path: t.path, copy: true, download: true})
}

function guide(t, otherPath, os) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const {title, description} = guideCopy[lang]
  const body = guideBody(t, {mcpUrl: MCP_URL, appHref, kimiPrompt: kimiMessage, logos: LOGOS, feedback: feedback[lang], os})
  return page({
    lang: t.lang, path: t.path, title, description, footer: t.footer, footerNav: t.footerNav,
    other: {...t.other, path: otherPath}, nav: [], navCta: t.navCta,
  }, body, {path: t.guideLink[0], copy: true})
}

// llms.txt (https://llmstxt.org): a plain summary for AI answer engines, built from the same copy as the page.
const plain = html => html
  .replace(/<button type="button" class="copy-button"[^>]*>.*?<\/button>/g, '')
  .replace(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g, '$2 ($1)')
  .replaceAll('<pre>', '\n\n')
  .replace(/<[^>]+>/g, '')
  .replaceAll('&amp;', '&')
export function llms() {
  const t = en
  return `# ForeverLink

> ${plain(t.faq[0][1])}

- Server URL (MCP, OAuth): ${MCP_URL}
- Homepage: ${SITE}/ (中文: ${SITE}/zh)
- Picture setup guide: ${SITE}/guide (中文: ${SITE}/zh/guide)
- Source code (MIT): ${REPO}
- Addon: ${ADDON.curseforge}
- Privacy: ${CLOUD}/privacy

## What it answers

${t.answers.map(([, label, ask]) => `- ${label}: "${ask}"`).join('\n')}

## Setup

1. Install the helper on the computer where you play. On Windows, download and open ForeverLinkSetup.exe from ${SITE}/download/windows. On Mac, paste \`${macCommand}\` into Terminal and press Return.
2. In your AI, add ${MCP_URL} as a custom MCP server with OAuth. You can also upload the plugin to ChatGPT or Claude from ${SITE}/download/plugin. Click Connect.
3. On the ForeverLink consent page, click Approve on this computer. Check your character on the local page and click Allow and connect. Back in the browser, click Connect to finish.

If nothing opens or your AI is on another device, open ForeverLink Pairing on the computer where you play. Get a pairing code there and paste it on the consent page. Click Continue, check your character, then click Allow read access. Type /flk guide in WoW chat to open the in-game guide.

## Connect an assistant

${englishAppIds.map(id => `### ${t.appNames[id]}\n\n${t.apps[id].map(step => `- ${plain(step)}`).join('\n')}${t.fallback[id] ? `\n\n${plain(t.fallback[id])}` : ''}`).join('\n\n')}

${otherAssistants.en}

## FAQ

${t.faq.map(([q, a]) => `### ${q}\n\n${plain(a)}`).join('\n\n')}

## Notes

- ${plain(feedback.en)}
- ${plain(feedback.zh)}
- ${t.footer}
`
}

export const content = {en, zh}
export const pages = {
  '/': source => home(en, source),
  '/zh': source => home(zh, source),
  '/guide': os => guide(en, zh.guideLink[0], os),
  '/zh/guide': os => guide(zh, en.guideLink[0], os),
}

export {REPO}
