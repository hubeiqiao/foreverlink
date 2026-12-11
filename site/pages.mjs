// Pages for wowforeverlink.com. Content is author-written HTML; nothing here comes from a request.
import {css} from './style.mjs'
import {claudeFallback, claudeSteps, copyUrl, copyValue, firstQuestion, guideBody, guideCopy, macCommand, otherAssistants, remoteAssistantSteps} from './guide.mjs'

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
    clearTimeout(reset)
    reset = setTimeout(() => { label.textContent = idle }, 1500)
  })
  button.hidden = false
}
`

export const downloadScript = `
const platform = navigator.userAgentData?.platform || navigator.platform
const os = /^win/i.test(platform) ? 'windows'
  : /^mac/i.test(platform) && navigator.maxTouchPoints < 2 ? 'mac' : null
if (os) {
  const primary = document.querySelector('.download-primary')
  const link = document.querySelector('.download-links [data-os="' + os + '"]')
  primary.href = link.href
  primary.firstElementChild.textContent = link.dataset.download
  link.hidden = true
}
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
  nav: [['/guide', 'Guide'], ['#how', 'How it works'], ['#addons', 'Addons'], ['#faq', 'FAQ']],
  navCta: 'Connect',
  guideLink: ['/guide', 'Follow the picture guide'],
  h1: ['<span class="wf">WoW Forever</span>', 'Your character, in your AI'],
  stage: {
    line: 'Level 60 Hunter', sync: 'Synced 28 s ago', sample: 'Sample data', topics: 'Example questions',
    demos: [
      ['fight', 'My fight', 'How did my last boss fight go?', 'combat · encounters',
        '<strong>Onyxia defeated in 3:42.</strong> Next pull, stay on her flank to avoid Flame Breath and keep shooting through the final stretch.',
        [['ability_marksmanship', 'Personal DPS', '568', ''], ['ability_hunter_quickshot', 'Cast uptime', '74%', ''], ['spell_fire_fire', '1 death at 2:58', 'Flame Breath', 'fix']]],
      ['raid', 'Raid', 'How did my raid do on the last boss?', 'combat · group',
        '<strong>Onyxia defeated in 3:42 at 5,280 raid DPS.</strong> Demohunter died to Flame Breath at 2:58. Tankmate died to a melee hit at 3:33. Ask for an anonymous review to share.',
        [['spell_frost_frostbolt02', 'Top damage', 'Frostcaster · 812 DPS', ''], ['spell_holy_heal', 'Top healing', 'Healbot · 604 HPS', '']]],
      ['ready', 'Readiness', 'Am I ready for Onyxia’s Lair?', 'readiness · raid',
        '<strong>You can enter.</strong> Improve your fire resistance before the pull.',
        [['spell_fire_firearmor', 'Fire resistance', '0', 'fix'], ['inv_misc_key_03', 'Attunement', 'Done', ''], ['inv_jewelry_amulet_03', 'Drakefire Amulet', 'In bags', '']]],
      ['auction', 'Auctions', 'What should I list at the auction house?', 'economy · listings',
        '<strong>Start with Heavy Leather.</strong> Your last four stacks sold within a day. Check tomorrow before listing more.',
        [['inv_misc_leatherscrap_07', 'Post now', '5 stacks of 20', ''], ['inv_misc_coin_02', 'Ask per stack', '2 gold', '']]],
    ],
  },
  feats: [['Boss fight reviews', 'Your own and your group’s boss fights from the last 14 days.'], ['Read-only', 'It can’t change your character or play the game.'], ['Near-live', 'Your AI fetches the latest when you ask.'], ['Your own character', 'Gear, bags, quests, gold, auctions.']],
  filmTitle: 'Watch it read a real character',
  download: {label: 'Download', windows: 'Download for Windows', mac: 'Download for Mac', guide: 'Setup guide'},
  check: ['Free', 'Open source'],
  film: 'en', filmLabel: 'ForeverLink launch film: ChatGPT reads a WoW Forever character', filmName: 'ForeverLink: your WoW Forever character, inside ChatGPT',
  appNames: englishAppNames,
  answersTitle: 'Ask anything about your character',
  answers: [
    ['inv_chest_plate04', 'Gear', 'What are my best upgrades, and where do I get them?'],
    ['inv_misc_bag_08', 'Bags and bank', 'Is anything in my bank an upgrade I can wear now?'],
    ['inv_misc_coin_01', 'Gold', 'Where did I earn the most gold per hour this week?'],
    ['inv_scroll_03', 'Quests and attunements', 'Which quests can I turn in now, and what’s next?'],
    ['inv_misc_head_dragon_01', 'Raid readiness', 'Am I ready for Onyxia’s Lair tonight?'],
    ['trade_engraving', 'Professions', 'What should I craft and sell this week?'],
    ['inv_misc_coin_02', 'Auctions', 'Should I relist or undercut any of my auctions?'],
    ['ability_marksmanship', 'Rotation', 'Are my action bars set up for my rotation?'],
  ],
  connectTitle: 'Connect your assistant',
  paths: [
    ['addon', 'With the addon', 'Your whole character, near-live', [
      ['inv_gizmo_02', 'Install the helper', `Windows: download and double-click <a href="/download/windows">ForeverLinkSetup.exe</a>. Mac: paste ${copyValue('en', 'mac', macCommand)} in Terminal and press Return. Setup installs the helper and addon, then opens ForeverLink Pairing.`],
      ['inv_misc_rune_01', 'Approve in your browser', `If your character is missing, log in to WoW and type <code>/reload</code>. Click <strong>Approve and link this browser</strong>, then <strong>Confirm link</strong>. If your AI is in a different web browser, choose <strong>AI in a different web browser? Copy link</strong> before confirming and open it there. The in-game guide walks you through the rest. Addon only: <a href="${ADDON.curseforge}">CurseForge</a>, <a href="${ADDON.wago}">Wago</a>.`],
      ['spell_holy_mindvision', 'Connect', `Add ForeverLink to your assistant below, then <strong>Allow read access</strong>. Ask ${firstQuestion.en}`],
    ], ['Gear', 'Bags and bank', 'Quests', 'Gold', 'Auctions', 'Encounters']],
    ['armory', 'Armory, no install', 'Public profile, after you log out', [
      ['spell_holy_mindvision', 'Add ForeverLink', 'Add it to your assistant below'],
      ['inv_misc_spyglass_02', 'Choose the Armory', '<strong>No addon? Use your Armory character</strong>'],
      ['inv_misc_book_11', 'Find your character', 'Name and surname, then <strong>Allow read access</strong>. Ask “Which of my gear has no enchant?”'],
    ], ['Gear', 'Talents', 'Stats', 'Professions']],
  ],
  urlLabel: 'Server URL',
  open: name => `Open ${name}`,
  status: {chatgpt: '<b>Official ChatGPT app in review.</b> Until it’s listed, upload the ForeverLink plugin.'},
  fallback: {
    chatgpt: 'No upload option? Use <strong>Add custom MCP server</strong> with the server URL and <strong>OAuth</strong>.',
    claude: claudeFallback('en', MCP_URL),
  },
  apps: {
    chatgpt: [
      '<a href="/download/plugin">Download ForeverLink-plugin.zip</a>, then <strong>Plugins</strong> → <strong>Add</strong> → <strong>Upload plugin archive</strong>.',
      '<strong>Install</strong>, <strong>Connect</strong>, then <strong>Allow read access</strong>.',
      'Type <code>@ForeverLink</code> in a new chat.',
    ],
    claude: claudeSteps('en'),
    ...remoteAssistantSteps.en,
  },
  authTitle: 'One click to allow',
  auth: {
    add: 'Upload the plugin', consent: 'Confirm your character', ask: 'Ask',
    page: 'Connect ForeverLink to ChatGPT', scope: 'Allow ChatGPT to read your WoW Forever character’s gear, inventory, quests, professions, auctions and gameplay activity.',
    safe: 'It can’t change your character or play the game.', character: 'Character', allow: 'Allow read access', cancel: 'Cancel',
    who: 'Demohunter', whoLine: 'Level 60 Hunter', question: 'Am I ready for Onyxia’s Lair?', tool: 'ForeverLink · readiness', answer: 'Almost. Your fire resistance is the gap.',
    stats: [['spell_fire_firearmor', 'Fire resistance', '0', 'fix'], ['inv_jewelry_talisman_11', 'Attunement', 'Done', ''], ['inv_hammer_20', 'Durability', '96%', '']],
  },
  note: 'Using another browser? Double-click <strong>ForeverLink Pairing</strong> on your desktop, click <strong>AI in a different web browser? Copy link</strong>, open it in that browser and click <strong>Confirm link</strong>.',
  howTitle: 'Near-live, read-only, yours',
  flow: [
    ['inv_misc_rune_01', 'WoW Forever', 'The addon records your own character as you play.'],
    ['inv_gizmo_02', 'Your computer', 'The companion reads what the game writes, within seconds. Saved data follows /reload or logout.'],
    ['inv_misc_lockbox_1', 'ForeverLink Cloud', 'Keeps only your latest snapshot, on Cloudflare.'],
    ['spell_holy_mindvision', 'Your assistant', 'Asks it through 8 read-only tools.'],
  ],
  never: ['Never reads game memory', 'Never presses keys', 'Never trades or posts auctions', 'Only your own group is kept'],
  data: [
    ['ForeverLink Cloud', `No email or password. Deleted 90 days after your last upload.`, `${CLOUD}/privacy`, 'Privacy'],
    ['Your own Cloudflare', 'Stays in your account. We never see it.', `${REPO}#self-hosted-cloudflare-setup`, 'Self-host'],
    ['Local only', 'Claude Desktop, Codex and others on your computer. Nothing uploaded.', `${REPO}#local-client-setup`, 'Local setup'],
  ],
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
  nav: [['/zh/guide', '教程'], ['#how', '原理'], ['#addons', '插件'], ['#faq', '问答']],
  navCta: '连接',
  guideLink: ['/zh/guide', '查看图文教程'],
  h1: ['<span class="wf">魔兽世界：无限</span>', '让 AI 读懂你的角色'],
  stage: {
    line: '60 级猎人', sync: '28 秒前同步', sample: '演示数据', topics: '示例问题',
    demos: [
      ['fight', '个人复盘', '我上一场首领战打得怎么样？', 'combat · encounters',
        '<strong>用时 3 分 42 秒，击败奥妮克希亚。</strong> 下次站在龙的侧面躲开烈焰吐息，最后阶段也能继续输出。',
        [['ability_marksmanship', '个人秒伤', '568', ''], ['ability_hunter_quickshot', '输出活跃时间', '74%', ''], ['spell_fire_fire', '2:58 阵亡', '烈焰吐息', 'fix']]],
      ['raid', '团队复盘', '上一个首领我们团打得怎么样？', 'combat · group',
        '<strong>我们用 3 分 42 秒击败奥妮克希亚，团队秒伤 5,280。</strong> Demohunter 在 2:58 死于烈焰吐息，Tankmate 在 3:33 被近战攻击击倒。想发给别人，可以请 AI 匿名整理。',
        [['spell_frost_frostbolt02', '输出最高', 'Frostcaster · 812 秒伤', ''], ['spell_holy_heal', '治疗最高', 'Healbot · 604 秒疗', '']]],
      ['ready', '团本准备', '我能去奥妮克希亚的巢穴了吗？', 'readiness · raid',
        '<strong>已经可以进本。</strong> 开打前先补一点火抗。',
        [['spell_fire_firearmor', '火焰抗性', '0', 'fix'], ['inv_misc_key_03', '进本资格', '已完成', ''], ['inv_jewelry_amulet_03', '龙火护符', '在背包', '']]],
      ['auction', '拍卖行', '现在挂什么到拍卖行比较好？', 'economy · listings',
        '<strong>先挂重皮。</strong> 你上次挂的四组一天内就卖完了。明天看看卖了多少，再决定要不要补货。',
        [['inv_misc_leatherscrap_07', '建议先挂', '5 组，每组 20 张', ''], ['inv_misc_coin_02', '每组挂价', '2 金', '']]],
    ],
  },
  feats: [['首领战复盘', '查看近 14 天的个人和团队战斗记录。'], ['只读', '不会改动角色，也不会替你操作。'], ['近实时', '你一问，AI 就去查最新数据。'], ['你的角色', '装备、背包、任务、金币和拍卖。']],
  filmTitle: '看它读一个真实角色',
  download: {label: '下载', windows: '下载 Windows 版', mac: '下载 Mac 版', guide: '安装教程'},
  check: ['免费', '开源'],
  film: 'zh', filmLabel: 'ForeverLink 宣传片：ChatGPT 读取《魔兽世界：无限》角色', filmName: 'ForeverLink：让 ChatGPT 读懂你的《魔兽世界：无限》角色',
  appNames: {chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', grok: 'Grok', perplexity: 'Perplexity', lechat: 'Le Chat by Mistral', workbuddy: 'WorkBuddy', doubao: '豆包', qwen: '千问办公', kimi: 'Kimi 工作'},
  answersTitle: '关于你的角色，直接问',
  answers: [
    ['inv_chest_plate04', '装备', '现在最值得换的装备是什么，去哪拿？'],
    ['inv_misc_bag_08', '背包和银行', '银行里有没有能直接换上的装备？'],
    ['inv_misc_coin_01', '金币', '这周在哪刷金每小时最多？'],
    ['inv_scroll_03', '任务和开门', '哪些任务现在能交，接下来做什么？'],
    ['inv_misc_head_dragon_01', '团本准备', '今晚打奥妮克希亚，我还差什么？'],
    ['trade_engraving', '专业技能', '用我会的配方，这周做什么卖最赚？'],
    ['inv_misc_coin_02', '拍卖行', '我挂的拍卖要不要压价或重新上架？'],
    ['ability_marksmanship', '输出循环', '我的动作条和输出手法有什么要改？'],
  ],
  connectTitle: '接进你的 AI 助手',
  paths: [
    ['addon', '装插件', '完整角色，近实时', [
      ['inv_gizmo_02', '安装助手', `Windows：下载并双击 <a href="/download/windows">ForeverLinkSetup.exe</a>。Mac：在「终端」粘贴 ${copyValue('zh', 'mac', macCommand)} 并回车。安装程序会装好助手和插件，并打开「ForeverLink 配对」页。`],
      ['inv_misc_rune_01', '在浏览器里批准', '如果页面还没显示角色，请登录游戏并输入 <code>/reload</code>。点<strong>批准并关联此浏览器</strong>，再点<strong>确认关联</strong>。如果 AI 在另一个网页浏览器里，请在确认前点<strong>AI 在另一个浏览器的网页里？复制链接</strong>，到那个浏览器打开并确认。游戏内的图文教程会带你完成后续步骤。'],
      ['spell_holy_mindvision', '连接', `在下面把 ForeverLink 加进 AI，点<strong>允许读取</strong>。试着问${firstQuestion.zh}`],
    ], ['装备', '背包和银行', '任务', '金币', '拍卖行', '首领战']],
    ['armory', '英雄榜，免安装', '公开资料，下线后更新', [
      ['spell_holy_mindvision', '添加 ForeverLink', '在下面把它加进 AI 助手'],
      ['inv_misc_spyglass_02', '选英雄榜', '<strong>没装插件？使用英雄榜角色</strong>'],
      ['inv_misc_book_11', '找到角色', '输入名字和姓氏，再点 <strong>允许读取</strong>。试着问「我哪几件装备没附魔？」'],
    ], ['装备', '天赋', '属性', '专业技能']],
  ],
  urlLabel: '服务器地址',
  open: name => `打开 ${name}`,
  status: {chatgpt: '<b>ChatGPT 官方插件审核中。</b>上架前，先上传 ForeverLink 插件包。'},
  fallback: {
    chatgpt: '没有上传选项？改用 <strong>Add custom MCP server</strong>，填服务器地址，认证选 <strong>OAuth</strong>。',
    claude: claudeFallback('zh', MCP_URL),
  },
  apps: {
    chatgpt: [
      '<a href="/download/plugin">下载 ForeverLink-plugin.zip</a>，再打开 <strong>Plugins</strong> → <strong>Add</strong> → <strong>Upload plugin archive</strong>。',
      '点 <strong>Install</strong>、<strong>Connect</strong>，再点 <strong>允许读取</strong>。',
      '新开对话输入 <code>@ForeverLink</code>。',
    ],
    claude: claudeSteps('zh'),
    ...remoteAssistantSteps.zh,
    workbuddy: [
      '「专家·技能·连接器」→「自定义连接器」→「添加 MCP」，粘贴后「保存」：' + copyValue('zh', 'json', workbuddyConfig, 'pre'),
      '点「信任」，再点 <strong>允许读取</strong>。亮绿点就连好了。',
    ],
    doubao: [
      '「插件·技能·伙伴」→「添加」→「新建自定义连接器」。',
      `名称 ${copyValue('zh', 'name', 'ForeverLink')}，传输类型 HTTP，粘贴服务器地址，「保存」。`,
      '点「去授权」，再点 <strong>允许读取</strong>。在「工作」模式里提问。',
    ],
    qwen: [
      '「扩展」→「连接器」→「添加」→「手动填写配置」。',
      `类型 Streamable HTTP，名称 ${copyValue('zh', 'name', 'foreverlink')}，粘贴服务器地址，「添加」。`,
      '尽快点 <strong>允许读取</strong>：千问办公等待授权的时间很短。',
      '在「已安装 → 自定义」里打开 <code>foreverlink</code> 的开关，它默认是关闭的。',
    ],
    kimi: [
      '在 Kimi 工作新建任务，输入 <code>/plugin</code>，选「创建插件」。',
      '发送：' + copyValue('zh', 'kimi', kimiMessage, 'pre'),
      '「插件」→「个人」→ ForeverLink →「安装」，再点 <strong>允许读取</strong>。之后跳到 <code>127.0.0.1</code> 是正常的。',
    ],
  },
  authTitle: '点一下就授权',
  auth: {
    add: '上传插件包', consent: '确认是你的角色', ask: '直接开问',
    page: '将 ForeverLink 连接到 ChatGPT', scope: '允许 ChatGPT 读取你的《魔兽世界：无限》角色的装备、背包、任务、专业、拍卖和游戏动态。',
    safe: '它不能修改你的角色，也不能代你玩游戏。', character: '角色', allow: '允许读取', cancel: '取消',
    who: 'Demohunter', whoLine: '60 级猎人', question: '我能去奥妮克希亚的巢穴了吗？', tool: 'ForeverLink · 团本准备', answer: '差一点，火焰抗性是短板。',
    stats: [['spell_fire_firearmor', '火焰抗性', '0', 'fix'], ['inv_jewelry_talisman_11', '进本资格', '已完成', ''], ['inv_hammer_20', '耐久度', '96%', '']],
  },
  note: '换了浏览器？双击桌面上的 <strong>ForeverLink Pairing</strong>，点<strong>「AI 在另一个浏览器的网页里？复制链接」</strong>，在那个浏览器打开后点<strong>确认关联</strong>。',
  howTitle: '近实时、只读，数据归你',
  flow: [
    ['inv_misc_rune_01', '魔兽世界：无限', '插件在你玩的时候，记下你自己角色的变化。'],
    ['inv_gizmo_02', '你的电脑', '助手几秒内读到游戏写出的记录；存档类数据在 /reload 或下线后跟上。'],
    ['inv_misc_lockbox_1', 'ForeverLink Cloud', '在 Cloudflare 上只保留你最新的一份数据。'],
    ['spell_holy_mindvision', '你的 AI 助手', '通过 8 个只读工具，按你的问题去查。'],
  ],
  never: ['不读游戏内存', '不模拟按键', '不交易、不上架拍卖', '只保留自己队伍'],
  data: [
    ['ForeverLink Cloud', '不需要邮箱和密码。最后一次上传 90 天后删除。', '/zh/privacy', '隐私政策'],
    ['你自己的 Cloudflare', '只存在你的账号里，我们看不到。', `${REPO}/blob/main/README.zh-CN.md#自托管-cloudflare-设置`, '自托管'],
    ['只在本机', '在你的电脑上给 Claude Desktop、Codex 等用，什么都不上传。', `${REPO}/blob/main/README.zh-CN.md#本地客户端设置`, '本地设置'],
  ],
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
    {'@type': 'VideoObject', '@id': `${SITE}${t.path}#film`, name: t.filmName, description: t.description, inLanguage: t.lang,
      thumbnailUrl: `${SITE}/media/film-${t.film}.jpg`, contentUrl: `${SITE}/media/film-${t.film}.mp4`, uploadDate: '2026-12-08', duration: 'PT50S',
      publisher: {'@id': `${SITE}/#org`}},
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
${t.film ? `<meta property="og:video" content="${SITE}/media/film-${t.film}.mp4">\n<meta property="og:video:type" content="video/mp4">\n<meta property="og:video:width" content="1600">\n<meta property="og:video:height" content="900">\n` : ''}<meta name="twitter:card" content="summary_large_image">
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
  <nav>${t.nav.map(([href, label]) => `<a class="hide" href="${href.startsWith('#') ? t.path + href : href}">${label}</a>`).join('')}<a href="${t.other.path}" hreflang="${t.other.lang}" lang="${t.other.lang}">${t.other.label}</a>${t.navCta ? `<a class="pill" href="${t.path}#connect">${t.navCta}</a>` : ''}</nav>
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

export function home(t, source = 'addon', version) {
  const lang = t.lang === 'en' ? 'en' : 'zh'
  const setupApps = lang === 'en' ? englishAppIds : ['doubao', 'qwen', 'kimi', 'chatgpt', 'claude', 'gemini', 'grok', 'perplexity', 'lechat', 'workbuddy']
  const heroApps = lang === 'en' ? englishAppIds.slice(0, 4) : ['chatgpt', 'claude', 'doubao', 'kimi']
  const filmApps = lang === 'en' ? englishAppIds : Object.keys(LOGOS)
  const guidePath = t.guideLink[0]
  const {download, stage} = t
  const body = `<main>
<section class="hero"><div class="drift" aria-hidden="true">${DRIFT.map(icon => `<span>${tile(icon, 'lg')}</span>`).join('')}</div><div class="wrap">
  <h1>${t.h1.map((line, i) => `<span class="line l${i + 1}">${line}</span>`).join(' ')}</h1>
  <div class="cta">
    <a class="btn gold download-primary" href="#connect"><span>${download.label}</span><span class="arrow" aria-hidden="true">↓</span></a>
    <div class="download-links">
      <a href="/download/windows" data-os="windows" data-download="${download.windows}">Windows</a>
      <a href="${guidePath}?os=mac#install" data-os="mac" data-download="${download.mac}">macOS</a>
      <a href="${guidePath}">${download.guide}</a>
    </div>
  </div>
  <ul class="check">${t.check.map(c => `<li>${c}</li>`).join('')}${version ? `<li>${version}</li>` : ''}</ul>
  <div class="stage">
    <div class="sheet">
      <div class="who">${tile('classicon_hunter')}<div><b>${t.auth.who}</b><span>${stage.line}</span></div></div>
      <ul class="slots">${SLOTS.map((icon, i) => `<li style="--i:${i}">${tile(icon, 'lg')}</li>`).join('')}</ul>
      <p class="sync"><i></i>${stage.sync}</p>
    </div>
    <div class="beam" aria-hidden="true"><i></i></div>
    <div class="chat pane">
      <div class="chat-top"><div class="chat-assistant" aria-hidden="true"><span class="rot">${heroApps.map(id => `<span>${LOGOS[id] ?? ''}${t.appNames[id]}</span>`).join('')}</span></div><span class="sample">${stage.sample}</span></div>
      <div class="demos" role="group" aria-label="${stage.topics}">
        ${stage.demos.map(([id], i) => `<input class="sr" type="radio" name="demo" id="demo-${id}" aria-controls="demo-panel-${id}"${i ? '' : ' checked'}>`).join('')}
        <div class="tablist">${stage.demos.map(([id, label]) => `<label for="demo-${id}">${label}</label>`).join('')}</div>
        <div class="panels">${stage.demos.map(([id, , question, tool, answer, rows]) => `
          <div class="demo p-${id}" id="demo-panel-${id}">
            <div class="bubble">${question}</div>
            <code class="chip">${tool}</code>
            <p class="ans">${answer}</p>
            <ul class="mini">${rows.map(([icon, label, value, tone]) => `<li>${tile(icon, 'sm')}<span>${label}</span><b class="${tone}">${value}</b></li>`).join('')}</ul>
          </div>`).join('')}
        </div>
      </div>
    </div>
    <ul class="feats">${t.feats.map(([b, d]) => `<li><b>${b}</b><span>${d}</span></li>`).join('')}</ul>
  </div>
</div><div class="embers" aria-hidden="true">${'<i></i>'.repeat(14)}</div></section>

<section id="film"><div class="wrap">
  <h2 class="head reveal">${t.filmTitle}</h2>
  <figure class="film reveal"><div class="screen"><video src="/media/film-${t.film}.mp4" poster="/media/film-${t.film}.jpg" autoplay muted loop playsinline controls preload="metadata" aria-label="${t.filmLabel}"></video></div></figure>
  <div class="with">${filmApps.map(id => `<a href="${appHref(id)}" rel="noopener">${LOGOS[id] ?? ''}${t.appNames[id]}</a>`).join('')}</div>
</div></section>

<section id="answers"><div class="wrap">
  <h2 class="head reveal">${t.answersTitle}</h2>
  <div class="ledger reveal">${t.answers.map(([icon, label, ask]) => `
    <div class="cell">${tile(icon)}<div><h3>${label}</h3><p>${ask}</p></div></div>`).join('')}
  </div>
</div></section>

<section id="connect"><div class="wrap">
  <h2 class="head reveal">${t.connectTitle}</h2>
  <p class="note guide-entry reveal"><a href="${t.guideLink[0]}">${t.guideLink[1]}</a></p>
  <div class="source reveal" id="start">
    ${t.paths.map(([id]) => `<input class="sr" type="radio" name="src" id="src-${id}"${id === source ? ' checked' : ''}>`).join('')}
    <div class="seg">${t.paths.map(([id, title, hint]) => `<label for="src-${id}"><b>${title}</b><span>${hint}</span></label>`).join('')}</div>
    ${t.paths.map(([id, , , nodes, gets]) => `<div class="route r-${id}">
      <ol class="nodes">${nodes.map(([icon, name, detail]) => `<li>${tile(icon, 'lg')}<div><b>${name}</b><p>${detail}</p></div></li>`).join('')}</ol>
      <ul class="gets">${gets.map(g => `<li>${g}</li>`).join('')}</ul></div>`).join('')}
  </div>

  <div class="setup reveal">
    ${copyUrl(lang, t.urlLabel, MCP_URL)}
    <div class="tabs">
      ${setupApps.map((id, i) => `<input class="sr" type="radio" name="app" id="app-${id}"${i ? '' : ' checked'}>`).join('')}
      <div class="tablist">${setupApps.map(id => `<label for="app-${id}">${LOGOS[id] ?? ''}${t.appNames[id]}</label>`).join('')}</div>
      <div class="panels">${setupApps.map(id => `
        <div class="panel p-${id}">${t.status[id] ? `<p class="status">${t.status[id]}</p>` : ''}<div>${steps(t.apps[id])}${t.fallback[id] ? `<p class="fallback">${t.fallback[id]}</p>` : ''}</div><aside><a class="btn ghost" href="${appHref(id)}" rel="noopener">${LOGOS[id] ?? ''}${t.open(t.appNames[id])} ↗</a></aside></div>`).join('')}
      </div>
    </div>
    <p class="note">${otherAssistants[lang]}</p>
  </div>

  <h3 class="minihead reveal">${t.authTitle}</h3>
  <div class="auth reveal">
    <figure class="win w1"><figcaption>${t.auth.add}</figcaption>
      <div class="pane"><span class="crumb">Plugins › Upload plugin archive</span><div class="field"><small>File</small><span class="type">ForeverLink-plugin.zip</span></div><span class="fake-btn">Upload</span></div></figure>
    <figure class="win w2"><figcaption>${t.auth.consent}</figcaption>
      <div class="pane"><div class="addr">mcp.wowforeverlink.com</div><img class="logo" src="${ICON}" alt="" width="36" height="36"><strong class="ptitle">${t.auth.page}</strong><p class="scope">${t.auth.scope}</p>
        <div class="char">${tile('classicon_hunter', 'sm')}<span><small>${t.auth.character}</small><b>${t.auth.who}</b> · ${t.auth.whoLine}</span></div>
        <div class="acts"><span class="fake-btn ghost">${t.auth.cancel}</span><span class="fake-btn gold">${t.auth.allow}<i class="cursor"></i></span></div><p class="safe">${t.auth.safe}</p></div></figure>
    <figure class="win w3"><figcaption>${t.auth.ask}</figcaption>
      <div class="pane"><div class="bubble">${t.auth.question}</div><div class="chip"><i>✓</i>${t.auth.tool}</div><p class="ans">${t.auth.answer}</p>
        <ul class="mini">${t.auth.stats.map(([icon, label, v, k]) => `<li>${tile(icon, 'sm')}<span>${label}</span><b class="${k}">${v}</b></li>`).join('')}</ul></div></figure>
  </div>
  <p class="note reveal">${t.note}</p>
</div></section>

<section id="how"><div class="wrap">
  <h2 class="head reveal">${t.howTitle}</h2>
  <div class="system reveal">
    <ol class="pipe">${t.flow.map(([icon, name, detail]) => `<li>${tile(icon, 'lg')}<div><b>${name}</b><p>${detail}</p></div></li>`).join('')}</ol>
    <ul class="never">${t.never.map(n => `<li>${n}</li>`).join('')}</ul>
    <div class="stores" id="data">${t.data.map(([title, text, href, link]) => `<div><h3>${title}</h3><p>${text}</p><a href="${href}">${link} →</a></div>`).join('')}</div>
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

## Setup (5 steps)

1. Get the helper from ${SITE}. On Windows, download ForeverLinkSetup.exe at ${SITE}/download/windows. On Mac, open Terminal.
2. Double-click ForeverLinkSetup.exe on Windows. On Mac, paste \`curl -fsSL ${SITE}/mac | bash\` into Terminal and press Return. Setup installs the helper and addon, then opens ForeverLink Pairing.
3. If your character is missing, log in to WoW and type /reload. Click Approve and link this browser, then Confirm link. For another web browser, choose AI in a different web browser? Copy link before confirming and open it there.
4. In ChatGPT or Claude, upload the plugin from ${SITE}/download/plugin. In other assistants, or without an upload option, add ${MCP_URL} as a custom MCP server and connect with OAuth.
5. Click Allow read access and ask your assistant about your character.

Type /flk guide in WoW chat to reopen the in-game guide. If you closed the pairing page, double-click ForeverLink Pairing on your desktop.

## Connect an assistant

${englishAppIds.map(id => `### ${t.appNames[id]}${t.status[id] ? `\n\n${plain(t.status[id])}` : ''}\n\n${t.apps[id].map(step => `- ${plain(step)}`).join('\n')}${t.fallback[id] ? `\n\n${plain(t.fallback[id])}` : ''}`).join('\n\n')}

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
  '/': (source, version) => home(en, source, version),
  '/zh': (source, version) => home(zh, source, version),
  '/guide': os => guide(en, zh.guideLink[0], os),
  '/zh/guide': os => guide(zh, en.guideLink[0], os),
}

export {REPO}
