// One page per question players search for. Facts: docs/DATA.md, docs/PERSONAL-PLANS.md and server/tool-query.mjs.
// Each page answers in its first paragraph, so a search or answer engine can quote it without the rest.
import {CHATGPT_LISTING, uses, usesList} from './guide.mjs'

const sell = 0, flip = 1, fight = 2, improve = 3, wipe = 4

export const answerPages = [
  {
    slug: '/chatgpt-plugin', listing: true, asks: [sell, fight, improve, wipe],
    en: {
      nav: 'ChatGPT plugin',
      title: 'ChatGPT plugin for WoW Forever, with a free addon | ForeverLink',
      description: 'ForeverLink is a ChatGPT plugin and free addon for WoW Forever. ChatGPT reads your own gear, bags, gold, professions, auctions and boss fights, then answers.',
      h1: 'The ChatGPT plugin <em>for WoW Forever</em>',
      answer: 'ForeverLink is a ChatGPT plugin with a free in-game addon. ChatGPT reads your own WoW Forever character: gear, bags, gold, quests, professions, auctions and boss fights. It is in ChatGPT’s plugin library, so you can search for “ForeverLink” there and connect it.',
      sections: [
        ['Set it up', [
          '<a href="/guide#install">Install the ForeverLink desktop app</a> on the Windows PC or Mac where you play. It installs the addon too.',
          `Open <a href="${CHATGPT_LISTING}" rel="noopener">ForeverLink in ChatGPT</a> and click <strong>Connect</strong>.`,
          'On the ForeverLink page, click <strong>Approve on this computer</strong> and check your character.',
        ]],
        ['Why it needs an addon', 'ChatGPT can’t see into the game, and WoW addons can’t go online. The addon records your character, the desktop app on your computer passes it on, and the plugin lets ChatGPT read it. Most changes in game arrive within seconds.'],
        ['What it can’t do', 'It only reads. It can’t play for you, press keys, trade, post auctions or change your character, and it never reads game memory.'],
        ['Which ChatGPT plan you need', 'Plugin access depends on your ChatGPT plan and region. If you can’t connect, the same ForeverLink works with <a href="/guide#app-claude">Claude, Gemini, Grok, Perplexity and Le Chat</a>.'],
        ['Added it by hand before?', 'That connection keeps working. To switch, connect the plugin first, check that it answers, then delete the old one.'],
      ],
    },
    zh: {
      nav: 'ChatGPT 插件',
      title: '《魔兽世界：无限》ChatGPT 插件：让 AI 读懂你的角色 | ForeverLink',
      description: 'ForeverLink 是《魔兽世界：无限》的 ChatGPT 插件，配一个免费的游戏插件。ChatGPT 能读到你自己的装备、背包、金币、专业、拍卖和首领战，再回答你的问题。',
      h1: '《魔兽世界：无限》的 <em>ChatGPT 插件</em>',
      answer: 'ForeverLink 是《魔兽世界：无限》的 ChatGPT 插件，配一个免费的游戏插件。ChatGPT 能读到你自己角色的装备、背包、金币、任务、专业、拍卖和首领战。它已经在 ChatGPT 的插件库里，搜索「ForeverLink」就能找到并连接。',
      sections: [
        ['怎么装', [
          '在玩游戏的 Windows 电脑或 Mac 上<a href="/zh/guide#install">安装 ForeverLink 客户端</a>，游戏插件会一起装好。',
          `打开 <a href="${CHATGPT_LISTING}" rel="noopener">ChatGPT 里的 ForeverLink</a>，点 <strong>Connect</strong>（连接）。`,
          '在 ForeverLink 页面点<strong>「在这台电脑上批准」</strong>，核对角色。',
        ]],
        ['为什么还要装游戏插件', 'ChatGPT 看不到游戏里的内容，魔兽插件又不能联网。所以由游戏插件记录角色，电脑上的客户端转交，ChatGPT 插件负责读取。游戏里的大部分变化，几秒后就能读到。'],
        ['它做不了什么', '它只能读取。不会替你玩，不会按键、交易、上架拍卖或改动角色，也从不读取游戏内存。'],
        ['需要什么 ChatGPT 套餐', 'ChatGPT 插件能否使用取决于你的套餐和地区。连不上的话，<a href="/zh/guide#app-doubao">豆包、Kimi 工作、千问办公、Claude 等</a>也能用同一个 ForeverLink。'],
        ['以前手动添加过', '原来的连接可以继续用。想换的话，先连接插件，确认能正常回答，再删掉旧的。'],
      ],
    },
  },
  {
    slug: '/auction-house', asks: [sell, flip],
    en: {
      nav: 'What to sell',
      title: 'What to sell on the WoW Forever auction house today | ForeverLink',
      description: 'What to sell on the WoW Forever auction house depends on your stock, your recipes and today’s prices. A free addon lets ChatGPT check all three.',
      h1: 'What should I sell on the <em>WoW Forever auction house?</em>',
      answer: 'On the WoW Forever auction house, sell what you already have, or can craft, where today’s price beats your costs and enough of it really sells. No fixed list can tell you that, because it depends on your bags, your recipes and the prices right now. ForeverLink is a free addon that lets ChatGPT read all three and work it out for your character.',
      sections: [
        ['What it checks', [
          'What is in your bags, bank and mailbox',
          'The recipes you know and what their materials cost',
          'Prices and supply on the faction and neutral auction houses, from public auction data and your own scans',
          'What you have listed now, what sold and what came back',
          'Official Blizzard changes that could move a price',
        ]],
        ['Get a better answer', [
          'In a city, right-click a banker, then a mailbox. Keep each window open for 5 seconds.',
          'Click Professions in the row of small menu buttons, then the tab of each of your professions. Wait until its recipes show.',
          'If you use <a href="https://www.curseforge.com/wow/addons/auctionator">Auctionator</a>: right-click an auctioneer in one of your faction’s cities, click the Auctionator tab at the bottom, then Full Scan at the top right. When the chat says “Finished processing”, wait 10 seconds and close the window.',
          'Wait 1 minute, then ask again.',
        ]],
        ['Before you list', 'An auction price is what sellers ask, not a promise that it sells. Look at the date on each price. ForeverLink never searches the auction house or posts for you, so what goes up is your decision.'],
      ],
    },
    zh: {
      nav: '拍卖行卖什么',
      title: '魔兽世界无限拍卖行卖什么、倒卖什么？按你的库存算 | ForeverLink',
      description: '《魔兽世界：无限》拍卖行卖什么，要看你的库存、专业配方和今天的价格。装个免费插件，让 ChatGPT、豆包把这三样一起算。',
      h1: '《魔兽世界：无限》拍卖行，<em>今天卖什么？</em>',
      answer: '卖你手上有的，或者做得出来的：今天的价格要高过成本，还得真有人买。固定的清单回答不了这个问题，因为它取决于你的背包、你的配方和此刻的价格。ForeverLink 是免费插件，让 ChatGPT、豆包读到你《魔兽世界：无限》角色的这三样，再一起算。',
      sections: [
        ['它会看什么', [
          '背包、银行和邮箱里有什么',
          '你会的配方，和材料要多少钱',
          '阵营和中立拍卖行的价格与存量，来自公开拍卖数据和你自己的扫描',
          '你正在挂的、已经卖掉的和被退回的',
          '可能影响价格的蓝贴',
        ]],
        ['怎么让答案更准', [
          '在主城右键点击银行职员，再右键点击邮箱，每个窗口保持打开 5 秒。',
          '点击屏幕上那排小菜单按钮里的「专业」，再点击你每个专业自己的标签页，等配方显示出来。',
          '如果你用 <a href="https://www.curseforge.com/wow/addons/auctionator">Auctionator</a>：右键点击本阵营主城的拍卖师，点击底部的「Auctionator」标签页，再点击右上角的「完整扫描」。聊天框出现「已完成处理」后等 10 秒，再关窗口。',
          '等 1 分钟，再问一次。',
        ]],
        ['上架之前', '拍卖行的价格是卖家的要价，不等于一定能卖掉。留意每个价格的日期。ForeverLink 不会替你搜索拍卖行，也不会替你上架，挂什么由你决定。'],
      ],
    },
  },
  {
    slug: '/gear-upgrades', asks: [improve],
    en: {
      nav: 'Gear upgrades',
      title: 'WoW Forever gear upgrades and pre-raid BiS for you | ForeverLink',
      description: 'Find your next WoW Forever gear upgrade from what you wear now. A free addon lets ChatGPT compare your gear, bags and bank with BiS and auction prices.',
      h1: 'What is my next <em>gear upgrade in WoW Forever?</em>',
      answer: 'Your next WoW Forever upgrade is the weakest slot you can realistically replace, not the top line of a BiS list. A list doesn’t know what you wear, what is in your bank or how much gold you have. ForeverLink is a free addon that lets ChatGPT read your character, whatever your class, and start from there.',
      sections: [
        ['What it checks', [
          'Every slot you wear, with enchants, item level and stats',
          'Better pieces already sitting in your bags or bank',
          'Upgrades your class and level can use, from dungeons, quests, vendors, PvP and professions',
          'Bind-on-equip pieces on the auction house, by item levels gained per gold',
          'Missing or weaker enchants',
          'Your hit chance against the cap for your class',
        ]],
        ['Pre-raid BiS', 'Tell it your spec and role, and ask it to compare your gear with a current BiS guide for your class. ForeverLink supplies your side, and your AI looks up the guide. Installing <a href="https://www.curseforge.com/wow/addons/dungeonsforever">DungeonsForever</a> adds its gear ranks and item sources.'],
        ['Check before you buy', 'ForeverLink ranks its own suggestions by item level. The better stats for your spec can sit on a lower item, so ask why a piece wins, and check it is still for sale.'],
      ],
    },
    zh: {
      nav: '装备提升',
      title: '魔兽世界无限装备提升、团本前毕业装：下一件换什么 | ForeverLink',
      description: '《魔兽世界：无限》下一件装备换什么？装个免费插件，ChatGPT、豆包就能对照你身上、背包和银行里的装备，把毕业装、附魔和拍卖行价格一起比。',
      h1: '《魔兽世界：无限》<em>下一件装备换什么？</em>',
      answer: '先换你现在最弱、又真能换到的那个部位，而不是照着毕业装清单从头追。清单不知道你身上穿什么、银行里有什么、手里有多少金。ForeverLink 是免费插件，让 ChatGPT、豆包读到你的《魔兽世界：无限》角色，任何职业都从你的现状算起。',
      sections: [
        ['它会看什么', [
          '每个部位的装备、附魔、物品等级和属性',
          '背包和银行里已经有的更好装备',
          '你的职业和等级能用的提升，来自地下城、任务、商人、PvP 和专业',
          '拍卖行上的装绑装备，按每金提升多少装等来排',
          '还没附魔，或者附魔偏弱的部位',
          '你的命中离本职业的上限还差多少',
        ]],
        ['团本前毕业装怎么问', '告诉它你的天赋和职责，让它拿你的装备和本职业最新的毕业装攻略对比。ForeverLink 提供你的现状，AI 去查攻略。装上 <a href="https://www.curseforge.com/wow/addons/dungeonsforever">DungeonsForever</a>，还能多出装备排名和来源。'],
        ['买之前看一眼', 'ForeverLink 自己的推荐按物品等级排序。装等低一点的装备，属性可能更适合你的天赋，所以要问清楚为什么选它，也要确认东西还在卖。'],
      ],
    },
  },
  {
    slug: '/wipe-review', asks: [wipe, fight],
    en: {
      nav: 'Wipe review',
      title: 'Why did we wipe? WoW Forever combat log analyzer | ForeverLink',
      description: 'See why your WoW Forever raid wiped. A free addon lets ChatGPT read your combat log: deaths, interrupts, dispels, damage and healing.',
      h1: 'Why did we wipe? <em>Ask ChatGPT about the fight</em>',
      answer: 'Start with the first death: who died, what killed them, and what was missed just before. ForeverLink is a free addon that lets ChatGPT read that from your WoW Forever combat log after a boss fight, so you can ask between pulls.',
      sections: [
        ['For the raid leader', [
          'Who died and to which ability',
          'Damage taken, healing and overhealing for each group member',
          'Interrupts and dispels',
          'Boss abilities that hit several people',
        ]],
        ['For your own play', [
          'Damage per second, casts and idle time',
          'Your mana over the fight, if Advanced Combat Logging is on',
          'What hit you and what killed you',
          'How much damage went to the boss instead of adds',
        ]],
        ['Where your own numbers come from', 'With addon 0.4.68 or newer, ForeverLink reads your own boss fights from the game’s built-in damage meter, when the game makes it available. Damage includes your pet’s. Damage taken is yours alone. Everything about the rest of the group comes from the combat log.'],
        ['Turning on the combat log', 'There is nothing to start. The addon turns on combat logging in dungeons and raids, except in China, and turns it off when you leave. The game can take a few minutes to write the log, so if the last pull is missing, ask again shortly.'],
        ['Next to Warcraft Logs', 'Warcraft Logs is the place for public rankings and full timelines. ForeverLink is for asking questions in plain words about your own group’s fights. They read the same log file, so you can use both.'],
        ['Your group’s privacy', 'Boss fights include your group’s names and combat numbers, except in China, where ForeverLink covers only your own play. They stay in your account for 14 days and are never public. You can ask for the review without names, or turn combat logging off in <code>/flk settings</code>.'],
      ],
    },
    zh: {
      nav: '首领战复盘',
      title: '魔兽世界无限首领战复盘：用 AI 看自己的打法 | ForeverLink',
      description: '《魔兽世界：无限》首领战打得怎么样？装个免费插件，让 ChatGPT、豆包看你自己的伤害、施法、承受伤害和死因，再告诉你先改什么。',
      h1: '这场首领战打得怎么样？<em>让 AI 看你的打法</em>',
      answer: '先看自己：伤害打了多少，技能放了几次，被什么打中，怎么死的。ForeverLink 是免费插件，首领战打完后，ChatGPT、豆包就能读到你在《魔兽世界：无限》里的这些数据，开下一把之前就能问。',
      sections: [
        ['自己能看到', [
          '伤害、治疗和施法次数',
          '你被什么打中，被什么打死',
          '空档时间，以及首领和小怪各打了多少（来自战斗日志）',
          '整场战斗的法力变化（来自高级战斗日志）',
        ]],
        ['数据从哪来', '打完首领，插件会读取游戏自带的伤害统计，不用手动开，需要 0.4.68 或更高版本的插件。伤害包含宠物，承受伤害只算你自己。在中国大陆以外，进地下城和团本时插件还会打开战斗日志，离开时再关掉。游戏写日志有时要几分钟，刚打完的那一把没出来，就稍后再问。'],
        ['队友的隐私', '在中国大陆，ForeverLink 只看你自己的打法。其他地区的首领战也包含队友的名字和战斗数据，在你的账号里保留 14 天，从不公开。不想包含队友，可以在 <code>/flk settings</code> 里关掉战斗记录。'],
      ],
    },
  },
  {
    slug: '/professions',
    en: {
      nav: 'Professions',
      title: 'What to craft for profit in WoW Forever, and level cheaply | ForeverLink',
      description: 'Which WoW Forever recipes are worth crafting, and what is the cheapest way to level? A free addon lets ChatGPT check the recipes and materials you have.',
      h1: 'What should I craft <em>with my professions?</em>',
      answer: 'Craft the recipes where the finished item sells for more than its materials, counting what you already own. To level up, compare what each skill point costs. ForeverLink is a free addon that lets ChatGPT read the WoW Forever recipes you have learned and do both sums for your character.',
      cards: [
        ['trade_engraving', 'Craft', 'Which of my recipes are worth crafting today? Count the materials I already have, and tell me what I would still need to buy.'],
        ['inv_scroll_03', 'Level up', 'What is the cheapest way to level my profession from where I am now? Give me the shopping list for the next steps.'],
      ],
      sections: [
        ['What it checks', [
          'Your profession ranks and every recipe you have learned',
          'Materials in your bags and bank',
          'What the missing materials cost at a vendor or on the auction house',
          'What the finished item is listed for, and how much of it is for sale',
          'Which recipes still give skill points',
        ]],
        ['Do this first', 'Open each profession window once in game, and your bank once. The game only shows recipes and bank items while those windows are open, so that is when the addon records them.'],
        ['Read the numbers as estimates', 'Skill-ups are partly luck, and prices move. If a price or a material is unknown, the total stays unknown instead of being guessed.'],
      ],
    },
    zh: {
      nav: '专业做什么',
      title: '魔兽世界无限专业做什么赚钱、怎么冲最省钱？ | ForeverLink',
      description: '《魔兽世界：无限》哪些配方值得做，冲专业怎么最省钱？装个免费插件，ChatGPT、豆包按你学会的配方和手上的材料来算。',
      h1: '《魔兽世界：无限》专业，<em>做什么划算？</em>',
      answer: '做成品卖价高过材料成本的配方，手上已有的材料也要算进去。想冲专业，就比每一点技能要花多少钱。ForeverLink 是免费插件，让 ChatGPT、豆包读到你在《魔兽世界：无限》里学会的配方，这两笔账都按你的角色来算。',
      cards: [
        ['trade_engraving', '做什么', '我会的配方里，今天哪些值得做？把我已有的材料算进去，再告诉我还要买什么。'],
        ['inv_scroll_03', '冲专业', '我的专业从现在的等级往上冲，怎么最省钱？列出接下来几步的购物清单。'],
      ],
      sections: [
        ['它会看什么', [
          '你的专业等级和学会的每个配方',
          '背包和银行里的材料',
          '缺的材料在商人或拍卖行要多少钱',
          '成品挂什么价，市面上有多少',
          '哪些配方还能涨技能',
        ]],
        ['先做这一步', '在游戏里把每个专业窗口打开一次，银行也打开一次。游戏只在窗口打开时显示配方和银行物品，插件就在那时记录。'],
        ['数字是估算', '涨技能有运气成分，价格也会变。缺了哪个价格或材料，总价就显示未知，不会乱猜。'],
      ],
    },
  },
]

export const answerPath = (lang, slug) => (lang === 'en' ? '' : '/zh') + slug

const labels = {
  en: {ask: 'Ask this', guide: 'Get the free addon', open: 'Open ForeverLink in ChatGPT', more: 'More answers'},
  zh: {ask: '这样问', guide: '免费安装', open: '在 ChatGPT 打开 ForeverLink', more: '更多问题'},
}

export const answerLinks = (lang, skip) => `<nav class="answer-links" aria-label="${labels[lang].more}">${answerPages.filter(({slug}) => slug !== skip)
  .map(item => `<a href="${answerPath(lang, item.slug)}">${item[lang].nav}</a>`).join('')}</nav>`

export function answerBody(item, lang, tile) {
  const c = item[lang], l = labels[lang]
  const cards = c.cards ?? item.asks.map(index => uses[lang][index])
  const section = ([title, body]) => `<section><h2>${title}</h2>${Array.isArray(body)
    ? `<${item.listing ? 'ol' : 'ul class="steps"'}>${body.map(line => `<li>${line}</li>`).join('')}</${item.listing ? 'ol' : 'ul'}>` : `<p>${body}</p>`}</section>`
  const [first, ...rest] = c.sections
  const ask = `<section><h2>${l.ask}</h2>${usesList(lang, tile, 'h3', cards)}</section>`
  return `<main class="answer">
  <h1>${c.h1}</h1>
  <p class="answer-lead">${c.answer}</p>
  <div class="answer-actions"><a class="btn gold" href="${item.listing ? CHATGPT_LISTING : answerPath(lang, '/guide')}"${item.listing ? ' rel="noopener"' : ''}>${item.listing ? l.open : l.guide}</a></div>
  ${item.listing ? section(first) + ask : ask + section(first)}
  ${rest.map(section).join('\n  ')}
  ${answerLinks(lang, item.slug)}
</main>`
}
