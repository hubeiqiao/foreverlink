import {offeredHelper} from './helper-offer.mjs'

// Every in-game or on-computer procedure that a player is asked to do, written for a complete beginner.
// The code that knows why something is missing adds steps('id') to its reason. That mark is invisible: the response
// boundary (withPlayerSteps) takes it out again and adds each marked procedure once, near the top of the answer.
// Labels: the game's own GlobalStrings for Forever (enUS, zhCN) and Auctionator's locale files.
// Workers have no filesystem access to the game TOC. check-data-catalog checks this mirror against it.
export const latestAddon = '0.4.87'

const OPEN = '\uE000', CLOSE = '\uE001', MARK = /\uE000([^\uE000\uE001]*)\uE001/g, REST = /\uE000[^\uE001]*$|[\uE000\uE001]/g

// 'recipes:Alchemy' passes a name to the procedure. The same procedure marked for several names is given once.
export const steps = (...ids) => ids.flat().filter(Boolean).map(id => OPEN + id + CLOSE).join('')
export const plain = text => text.includes(OPEN) || text.includes(CLOSE) ? text.replace(MARK, '').replace(REST, '') : text

// Marked text whose step now belongs to another sentence.
export const sameSteps = text => (text.match(MARK) ?? []).join('')
// A copy without marks, for a part of the answer that the boundary does not finish.
export const unmarked = value => typeof value === 'string' ? plain(value) : !value || typeof value !== 'object' ? value
  : Array.isArray(value) ? value.map(unmarked) : Object.fromEntries(Object.entries(value).map(([key, row]) => [key, unmarked(row)]))

// Cloud holds a scan or fight until a /live proves its login (server/namesakes.mjs). A sentence that asks for a scan of
// such a house would have the player repeat it.
export function withArriving(out, {houses, fights}, {market, combat}) {
  const at = house => new Date(houses[house] * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
  const scanned = Object.keys(houses)
  const wait = ' It shows up once the game reports again, usually within a minute while the character is logged in.'
  const said = house => `A full scan of the ${house} auction house from ${at(house)} has reached ForeverLink and is being matched to its character.` + wait
  let asked = false
  // Other parts find rows of an answer by identity, so only the sentences are replaced.
  const walk = node => {
    for (const [key, value] of Object.entries(node)) {
      if (value && typeof value === 'object') walk(value)
      const house = typeof value === 'string' && scanned.find(name => value.includes(OPEN + 'auction_scan:' + name + CLOSE))
      if (!house) continue
      asked = true
      node[key] = said(house)
    }
  }
  if (scanned.length) walk(out)
  const say = [...(market || asked ? scanned.map(house => said(house) + ' Do not ask the player to scan it again, and do not call the scan missing.') : []),
    ...(combat && fights ? [`${fights} boss fight${fights > 1 ? 's have' : ' has'} reached ForeverLink and ${fights > 1 ? 'are' : 'is'} being matched to the character.${wait} Do not call ${fights > 1 ? 'them' : 'it'} missing.`] : [])]
  if (!say.length) return out
  return {arriving: say.join(' '), ...out}
}

const PROFESSIONS = {Alchemy: '炼金术', Blacksmithing: '锻造', Cooking: '烹饪', Enchanting: '附魔', Engineering: '工程学', 'First Aid': '急救',
  Leatherworking: '制皮', Smelting: '熔炼', Tailoring: '裁缝'}
const professionName = (name, zh) => zh ? PROFESSIONS[name] ?? name : Object.keys(PROFESSIONS).find(key => PROFESSIONS[key] === name) ?? name
const listed = (names, zh) => zh ? names.join('、') : names.join(', ').replace(/, ([^,]+)$/, ' and $1')
const reload = ['Click into the chat (press Enter), type /reload and press Enter. The screen reloads for a few seconds.',
  '按回车打开聊天框，输入 /reload，再按回车。画面会重新加载几秒。']
const characterWindow = ['Click the Character Info button in the row of small menu buttons.', '点击屏幕上那排小菜单按钮里的「角色信息」。']
const closeLater = ['Keep the window open for 5 seconds, then close it.', '窗口保持打开 5 秒，再关掉。']
const askAgain = ['Ask again. The answer then has this data.', '再问一次，答案里就有这些数据了。']
const now = ['A few seconds.', '几秒钟。'], minute = ['About 1 minute.', '约 1 分钟。'], saved = ['Up to 5 minutes.', '最多 5 分钟。']
const autoscan = ['Click the Auctionator tab at the bottom of the window.', '点击窗口底部的「Auctionator」标签页。']
const auctioneer = names => names.includes('neutral')
  ? names.length > 1 ? ['Do all of this twice: first at an auctioneer in one of your faction’s cities, then at a neutral auction house, which both factions share.',
    '下面的步骤做两遍：先去本阵营主城的拍卖师，再去两个阵营共用的中立拍卖行。']
    : ['Go to an auctioneer of the neutral auction house, which both factions share.', '去中立拍卖行（两个阵营共用）找拍卖师。']
  : ['Go to an auctioneer in one of your faction’s cities, not to the neutral auction house that both factions share.', '去本阵营主城找拍卖师，不要去两个阵营共用的中立拍卖行。']
const visit = (goal, who, more = []) => () => ({goal, steps: [who, ...more, closeLater], wait: now, worked: askAgain})
const panel = (goal, tab, more = []) => ({goal, steps: [['Leave combat.', '先脱离战斗。'], characterWindow, tab, ...more], wait: now, worked: askAgain})
const tabs = {reputation: ['Reputation', '声望'], currency: ['Currency', '货币'], skills: ['Skills', '技能']}

// Disconnect comes first: an AI app that is already connected, for example to an Armory character, shows no Connect button.
const approve = [
  ['In ChatGPT, open Settings, then Plugins (or Apps), and choose ForeverLink. If it is connected, click Disconnect. Then click Connect. In another AI app, do this in its list of connectors.',
    '在 ChatGPT 里打开「设置」→「插件」（或「应用」），选择 ForeverLink。如果显示已连接，先断开，再点击「连接」。用别的 AI 应用时，在它的连接器列表里这样做。'],
  ['On the page that opens in your browser, click Approve on this computer.', '在浏览器打开的页面上，点击「在这台电脑上批准」。'],
  ['Choose the line with your character’s name and click Allow and connect.', '选择有你角色名字的那一行，点击「允许并连接」。']]

// Each text is [English, Chinese]. The order here is the order of the answer: what must work first comes first.
const PROCEDURES = {
  helper_install: () => ({goal: ['Connect the game to your AI', '把游戏连接到你的 AI'], steps: [
    ['On the Mac or Windows PC where you play, open https://wowforeverlink.com and install the ForeverLink desktop app. It also installs the addon.', '在你玩游戏的 Mac 或 Windows 电脑上打开 https://wowforeverlink.com，安装 ForeverLink 客户端。它会一起装好插件。'],
    ['Start World of Warcraft, or quit it fully and start it again if it was open. Log in to your character.', '启动魔兽世界；如果已经开着，先完全退出再启动。登录你的角色。'], reload, ...approve],
  wait: saved, worked: ['Ask again. The answer then names your character’s bags or gold.', '再问一次，答案里会出现你角色的背包或金币。']}),
  helper_restart: () => ({goal: ['Start the ForeverLink desktop app again', '让 ForeverLink 客户端重新运行'], steps: [
    ['Finish what you are doing and close the game.', '先把游戏里手头的事做完，然后关掉游戏。'],
    ['Sign out of Windows or macOS and sign in again, or restart the computer. Do this before you start the game.', '注销 Windows 或 macOS，再重新登录，或者重启电脑。这一步要在启动游戏之前做。'],
    ['The desktop app starts in the background. No need to click or download anything.', 'ForeverLink 客户端会在后台自动启动，不用点击或下载。'],
    ['Start the game and log in to your character.', '启动游戏，登录你的角色。']],
  wait: minute, worked: ['Ask again. It worked if the data is only minutes old. If not, ask “Is ForeverLink connected?”', '再问一次。答案里的数据时间是最近几分钟，就说明好了。如果没好，问「ForeverLink 连上了吗？」，会得到下一步。']}),
  helper_reinstall: () => ({goal: ['Only if you already restarted and it is still offline: see whether the desktop app was removed, then install it again', '只有已经重启过、还是连不上时才做：看看客户端是不是被删除了，再重新安装'], steps: [
    ['On a Mac, open https://wowforeverlink.com, follow the install steps there and go to the last step. The next steps are for Windows.', '如果是 Mac，打开 https://wowforeverlink.com/zh ，按那里的步骤重新安装，然后直接看最后一步。下面几步是给 Windows 的。'],
    ['Open the Start menu, type Windows Security and open it. Click Virus & threat protection, then Protection history.', '打开「开始」菜单，输入「Windows 安全中心」并打开。点击「病毒和威胁防护」，再点击「保护历史记录」。'],
    ['Look for an entry with ForeverLink.exe or ForeverLinkSetup.exe and click it. It shows whether Windows removed the file. Another antivirus program has its own history. If there is no entry, go on.', '找有没有 ForeverLink.exe 或 ForeverLinkSetup.exe 的记录，点开就能看到 Windows 是不是删除了它。如果用的是别的杀毒软件，看它自己的历史记录。没有记录也继续往下做。'],
    ['ForeverLinkSetup.exe is not digitally signed, so Windows cannot show who published it. Microsoft Defender removes it on some computers and may do so again. We asked Microsoft to review it. Keep your protection on. You decide whether to install it again.', 'ForeverLinkSetup.exe 没有数字签名，所以 Windows 无法显示发布者。微软的 Defender 在部分电脑上会删除它，重新安装后也可能再被删，我们已经请微软复查。请保持杀毒防护开启。要不要重新安装，由你决定。'],
    ['To install it, open https://wowforeverlink.com/download/windows in your browser. It downloads ForeverLinkSetup.exe.', '要安装的话，用浏览器打开 https://wowforeverlink.com/download/windows ，会下载 ForeverLinkSetup.exe。'],
    [`Optional: compare the file’s SHA-256 checksum with SHA256SUMS.txt at https://github.com/hubeiqiao/foreverlink/releases/tag/v${offeredHelper}. With the 7-Zip app, right-click the file and choose CRC SHA, then SHA-256.`, `可选：把文件的 SHA-256 校验值和 https://github.com/hubeiqiao/foreverlink/releases/tag/v${offeredHelper} 里的 SHA256SUMS.txt 对比。装了 7-Zip 的话，右键点文件，选「CRC SHA」→「SHA-256」就能看到。`],
    ['Close the game, open the file and click Install or Update. Wait for setup to finish. If Windows removes it again, stop here and send the name shown in Protection history to support@wowforeverlink.com.', '关掉游戏，打开这个文件，点「安装」或「更新」，等到提示安装完成。如果 Windows 又把它删除了，就先停下，把「保护历史记录」里显示的名称发到 support@wowforeverlink.com。'],
    ['Did setup stop with an error, or is the ForeverLink (formerly ForeverLink Pairing) desktop icon blank? Right-click the file you just downloaded, choose Run as administrator, then click Yes. That repairs an older install and is needed only once.', '如果安装报错，或者桌面上的 ForeverLink（旧版叫 ForeverLink Pairing）图标是空白的：右键点刚下载的这个文件，选「以管理员身份运行」，再点「是」。这样能修好以前的安装，只需要做一次。'],
    ['If Windows asks for a password instead, do not continue: your Windows account is not an administrator. Write to support@wowforeverlink.com.', '如果 Windows 要求输入密码，不要继续：你的 Windows 账号不是管理员。请写邮件到 support@wowforeverlink.com。'],
    ['Start the game and log in to your character.', '启动游戏，登录你的角色。']],
  wait: minute, worked: ['Ask again. It worked if the answer gives a time from the last few minutes.', '再问一次。答案里的数据时间是最近几分钟，就说明好了。']}),
  helper_network: () => ({goal: ['Only if the desktop app is installed and still nothing arrives: see whether your network blocks it', '只有客户端已经装好、还是没有任何数据时才做：看看是不是网络挡住了'], steps: [
    ['Close the game. Turn off any VPN, proxy or game accelerator.', '关掉游戏，再关掉 VPN、代理和游戏加速器。'],
    ['Connect the computer to another network, for example your phone’s hotspot.', '让电脑连上另一个网络，比如手机热点。'],
    ['Restart the computer while it stays on that network. Without the restart the desktop app may keep the old connection.', '保持连着这个网络，重启电脑。不重启的话，客户端可能还在用原来的连接。'],
    ['Start the game and log in to your character.', '启动游戏，登录你的角色。'],
    ['If it works there but not at home, your home network, accelerator or security program blocks ForeverLink. Send that to support@wowforeverlink.com.', '如果这样能用、换回家里的网络又不行，就是家里的网络、加速器或安全软件挡住了 ForeverLink。把这个结果发到 support@wowforeverlink.com。'],
    ['After the test, turn your VPN, proxy or accelerator back on.', '试完以后，把 VPN、代理或加速器重新打开。']],
  wait: ['3 minutes', '3 分钟'], worked: ['Ask “Is ForeverLink connected?” It worked if the answer gives a time from the last few minutes.', '问「ForeverLink 连上了吗？」。答案里的数据时间是最近几分钟，就说明好了。']}),
  helper_update: () => ({goal: ['Update the ForeverLink desktop app', '更新 ForeverLink 客户端'], steps: [
    ['Finish what you are doing, then close the game.', '先把游戏里手头的事做完，然后关掉游戏。'],
    ['Mac only — Open https://wowforeverlink.com/download/mac/start and follow the page. If offered, open ForeverLink-macos.dmg, double-click ForeverLink and click Update.', '仅限 Mac — 打开 https://wowforeverlink.com/download/mac/start 按页面提示操作。如果提供了 ForeverLink-macos.dmg，打开它，双击 ForeverLink，点击「更新」。'],
    ['Windows only — Open https://wowforeverlink.com/download/windows/start and double-click ForeverLinkSetup.exe in Downloads. Click Update.', '仅限 Windows — 打开 https://wowforeverlink.com/download/windows/start ，在「下载」中双击 ForeverLinkSetup.exe，点击「更新」。'],
    ['Windows only — If setup reports a file access error on an older install, right-click ForeverLinkSetup.exe and choose Run as administrator. If Windows asks for a password instead, do not continue. Contact support@wowforeverlink.com.', '仅限 Windows — 如果旧版安装时提示文件访问错误，右键点击 ForeverLinkSetup.exe，选择「以管理员身份运行」。如果 Windows 要求输入密码，不要继续，请联系 support@wowforeverlink.com。'],
    ['Wait for the update to finish. Your AI connections stay in place.', '等待更新完成。原有的 AI 连接会保留。'],
    ['Start the game and log in to your character.', '启动游戏，登录你的角色。']],
  wait: minute, worked: ['Ask again. It worked if the answer gives a time from the last few minutes.', '再问一次。答案里的数据时间是最近几分钟，就说明好了。']}),
  login: () => ({goal: ['Let ForeverLink read your character', '让 ForeverLink 读取你的角色'], steps: [
    ['On the character selection screen, press Esc and click AddOns. Tick ForeverLink, then click Okay.', '在选择角色的界面按 Esc，点击「插件」，勾选 ForeverLink，点击「确定」。'],
    ['Enter the world with this character and stay out of combat.', '用这个角色进入游戏，不要进入战斗。']],
  wait: minute, worked: ['Ask again. If it is still missing, restart the computer and log in to the game again.', '再问一次。如果还是没有，重启电脑，再登录游戏。']}),
  first_save: () => ({goal: ['Send your character for the first time', '第一次发送你的角色'], steps: [
    ['Quit World of Warcraft fully, then start it again. A game that was open during the install has not loaded ForeverLink yet.', '完全退出魔兽世界，再重新启动。安装时开着的游戏还没有载入 ForeverLink。'],
    ['On the character selection screen, press Esc and click AddOns. Tick ForeverLink, then click Okay. If it is not in the list, install it again from https://wowforeverlink.com.', '在选择角色的界面按 Esc，点击「插件」，勾选 ForeverLink，点击「确定」。如果列表里没有，到 https://wowforeverlink.com/zh 重新安装。'],
    ['Enter the world with the character you want to ask about and stay out of combat.', '用你想问的那个角色进入游戏，不要进入战斗。'], reload],
  wait: saved, worked: ['Ask again. The answer then names your character. If not, restart the computer, log in to the game and type /reload once more.', '再问一次，答案里会出现你的角色。如果没有，重启电脑，登录游戏，再输入一次 /reload。']}),
  choose_account: () => ({goal: ['Only if the steps above did not help: choose the right WoW account', '只有上面的步骤没有用时才做：选择正确的魔兽账号'], steps: approve,
  wait: minute, worked: ['Your browser returns to your AI app. Ask again.', '浏览器会回到你的 AI 应用。再问一次。']}),
  update_addon: () => ({goal: ['Update the ForeverLink addon', '更新 ForeverLink 插件'], steps: [
    ['Quit World of Warcraft fully.', '完全退出魔兽世界。'],
    ['Open the CurseForge app. Choose World of Warcraft and its Forever version, search for ForeverLink and update it. If it is not there yet, install it.', '打开 CurseForge 应用，选择 World of Warcraft 和它的 Forever 版本，搜索 ForeverLink 并更新。如果那里还没有，就安装。'],
    ['No CurseForge app? Open https://wowforeverlink.com, click Download the addon and follow the steps there.', '没有 CurseForge 应用？打开 https://wowforeverlink.com/zh，点击「下载游戏插件」，按那里的步骤做。'],
    ['Start the game again and log in. /reload is not enough after an update.', '重新启动游戏并登录。更新之后只输入 /reload 不够。']],
  wait: minute, worked: askAgain}),
  restart_game: () => ({goal: ['Load the new addon version', '载入新版插件'], steps: [['Quit World of Warcraft fully. /reload is not enough.', '完全退出魔兽世界。只输入 /reload 不够。'],
    ['Start the game again and log in to your character.', '重新启动游戏，登录你的角色。']], wait: minute, worked: askAgain}),
  install: names => ({goal: [`Install ${listed(names)}`, `安装 ${listed(names, true)}`], steps: [
    ['Quit World of Warcraft fully.', '完全退出魔兽世界。'],
    ['Open the CurseForge app (free, from curseforge.com). Choose World of Warcraft and its Forever version.', '打开 CurseForge 应用（免费，在 curseforge.com 下载），选择 World of Warcraft 和它的 Forever 版本。'],
    names.length > 1 ? [`Search for each of these and click Install: ${listed(names)}.`, `逐个搜索并点击 Install（安装）：${listed(names, true)}。`]
      : [`Search for ${names[0]} and click Install.`, `搜索 ${names[0]}，点击 Install（安装）。`],
    ['Start the game again. /reload does not find new addons.', '重新启动游戏。/reload 找不到新装的插件。'],
    ['On the character selection screen, press Esc, click AddOns, tick everything that belongs to it and click Okay. Then log in.', '在选择角色的界面按 Esc，点击「插件」，勾选它的所有条目，点击「确定」，再登录。']],
  wait: saved, worked: ['It is ticked in the AddOns list. Ask again after your next step.', '「插件」列表里它已勾选。做完接下来的步骤后再问一次。']}),
  enable: names => ({goal: [`Turn on ${listed(names)}`, `启用 ${listed(names, true)}`], steps: [
    ['Log out to the character selection screen, press Esc and click AddOns.', '返回选择角色的界面，按 Esc，点击「插件」。'],
    [`Tick ${listed(names)} and everything that belongs to it, then click Okay.`, `勾选 ${listed(names, true)} 和它的所有条目，点击「确定」。`],
    ['Log in to this character and play for a minute.', '登录这个角色，玩一分钟。'], reload],
  wait: saved, worked: askAgain}),
  recipes: marked => {
    const names = [...new Set(marked.map(name => professionName(name)))], windows = names.length ? names : null, smelting = names.includes('Smelting')
    const crafts = names.filter(name => name !== 'Smelting')
    return {goal: ['Record your recipes', '记录你的配方'], steps: [
      ['Leave combat. Click the Professions button in the row of small menu buttons.', '先脱离战斗。点击屏幕上那排小菜单按钮里的「专业」。'],
      ...(crafts.length || !windows ? [windows
        ? [`Click the profession’s own tab at the edge of the window: ${listed(crafts)}. The first page, the overview, is not enough.`, `点击窗口边上这个专业自己的标签页：${listed(crafts.map(name => professionName(name, true)), true)}。只看第一页总览不行。`]
        : ['Click the tab of each crafting profession at the edge of the window. The first page, the overview, is not enough.', '逐个点击窗口边上每个制造专业自己的标签页。只看第一页总览不行。']] : []),
      ...(smelting ? [['For Mining, open Smelting: click Smelting beside Mining on the first page.', '采矿要打开「熔炼」：在第一页的采矿旁边点击「熔炼」。']] : []),
      ['Wait on each tab until the recipes show, then 5 more seconds.', '每个标签页都等到配方显示出来，再等 5 秒。']],
    wait: now, worked: ['You see the recipe list on each tab. Ask again. It stays recorded.', '每个标签页都能看到配方列表。再问一次。记录会一直保留。']}
  },
  scan_detail: () => ({goal: ['Make Auctionator read the quantity at each price', '让 Auctionator 读取每个价位的数量'], steps: [
    ['Right-click an auctioneer.', '右键点击拍卖师。'], autoscan,
    ['Click Open Addon Options, then Advanced in the list on the left under Auctionator.', '点击「打开插件选项」，再点左侧列表里 Auctionator 下面的「高级」。'],
    ['Tick “Use alternate slower scan mode by default” and close the options.', '勾选「默认使用较慢的备用扫描模式」，关闭选项。']],
  wait: ['None. This scan can run once every 15 minutes.', '不用等。这种扫描每 15 分钟可以做一次。'], worked: ['The box stays ticked. Then do the scan.', '勾选保留着就成功了。然后做扫描。']}),
  // 'gear' stands beside the house: reading the stats of a whole house takes the addon longer than the prices.
  auction_scan: names => ({goal: ['Scan the auction house', '扫描拍卖行'], steps: [auctioneer(names.filter(name => name !== 'gear')),
    ['Right-click the auctioneer.', '右键点击拍卖师。'], autoscan,
    ['Click the Full Scan button at the top right.', '点击右上角的「完整扫描」按钮。'],
    ['Do not close the window. A percentage above the button shows the progress.', '不要关窗口。按钮上方的百分比是进度。'],
    names.includes('gear')
      ? ['When the chat says “Finished processing … items.”, leave the auction house window open for 5 more minutes. Do not type /reload, log out or fight until then.', '聊天框出现「已完成处理 … 件物品。」后，让拍卖行窗口再开 5 分钟。这 5 分钟里不要输入 /reload、不要退出、不要战斗。']
      : ['When the chat says “Finished processing … items.”, wait 10 seconds, then close the window. Stay logged in for 1 minute.', '聊天框出现「已完成处理 … 件物品。」后等 10 秒，再关窗口。保持在线 1 分钟。']],
  wait: names.includes('gear') ? ['Until the chat message, then about 5 minutes.', '等到聊天框出现那句话，再过约 5 分钟。']
    : ['Until the chat message, then about 1 minute.', '等到聊天框出现那句话，再过约 1 分钟。'], worked: ['You saw the chat message. Ask again. The answer then has prices with today’s date.', '看到了那句话就成功了。再问一次，答案里会有今天的价格。']}),
  gear_reading: () => ({goal: ['Let the addon finish reading the scanned gear', '让插件读完扫描到的装备'], steps: [
    ['Log in with the character that did the scan, if you are not in the game.', '如果不在游戏里，用做扫描的那个角色登录。'],
    ['Leave combat and stay logged in. You do not have to scan again or open anything.', '脱离战斗，保持在线。不用重新扫描，也不用打开任何窗口。']],
  wait: ['About 5 minutes out of combat.', '脱离战斗后约 5 分钟。'], worked: ['Ask again. The answer then lists gear with its stats.', '再问一次，答案里会列出装备和属性。']}),
  own_auctions: names => ({goal: names.includes('bids') ? ['Read your auctions and bids', '读取你的拍卖和竞标'] : ['Read your own auctions', '读取你自己的拍卖'], steps: [
    ['Go to the auction house where you sell and right-click the auctioneer.', '去你上架的那个拍卖行，右键点击拍卖师。'],
    ['Click the Transactions tab at the bottom of the window. The Auctions list opens.', '点击窗口底部的「交易」标签页，会显示「拍卖」列表。'],
    ...(names.includes('bids') ? [['Click Bids at the top as well.', '再点击上方的「竞标」。']] : []), closeLater],
  wait: now, worked: askAgain}),
  bank: visit(['Read your bank', '读取你的银行'], ['Go to a banker in a city and right-click the banker.', '去主城找银行职员，右键点击他。']),
  mailbox: visit(['Read your mailbox', '读取你的邮箱'], ['Go to a mailbox and right-click it.', '找到一个邮箱，右键点击。'], [['Wait until your letters are listed.', '等信件都显示出来。']]),
  guild_bank: visit(['Read the guild bank', '读取公会银行'], ['Go to a guild bank vault in a city and right-click it.', '去主城的公会银行，右键点击。'],
    [['Click each tab at the side, one after the other, and wait until its items show.', '逐个点击侧边的每个标签页，等物品显示出来。']]),
  stable: visit(['Read your stabled pets', '读取兽栏里的宠物'], ['Go to a stable master and right-click them.', '找到兽栏管理员，右键点击。'], [['If a conversation opens, choose the stable.', '如果先弹出对话，选择兽栏那一项。']]),
  flight_master: visit(['Read your flight points', '读取你的飞行点'], ['Go to a flight master and right-click them.', '找到飞行管理员，右键点击。'], [['If a conversation opens, choose to travel. The flight map opens. You do not have to fly.', '如果先弹出对话，选择飞行，打开飞行地图。不用真的飞走。']]),
  vendor: visit(['Read what a vendor sells', '读取商人卖什么'], ['Go to that vendor and right-click them.', '找到那个商人，右键点击。'], [['If a conversation opens, choose to see the goods.', '如果先弹出对话，选择查看货物。']]),
  repair_vendor: visit(['Read your repair cost', '读取修理费用'], ['Go to a vendor who repairs gear, such as a weapon or armor vendor, and right-click them.', '找到能修理装备的商人，例如卖武器或护甲的，右键点击。']),
  pvp: () => panel(['Read your PvP rank and honor', '读取 PvP 军衔和荣誉'], ['Click the Player vs. Player tab at the side of that window.', '点击这个窗口侧边的「PvP」标签页。'], [closeLater]),
  expand: names => {
    const [kind = 'reputation'] = names, [en, zh] = tabs[kind] ?? tabs.reputation
    return panel([`Open the collapsed groups in ${listed(names.map(name => (tabs[name] ?? tabs.reputation)[0]))}`, `展开${listed(names.map(name => (tabs[name] ?? tabs.reputation)[1]), true)}里收起的分组`],
      names.length > 1 ? [`Click these tabs at the side, one after the other: ${listed(names.map(name => tabs[name][0]))}.`, `逐个点击侧边的标签页：${listed(names.map(name => `「${tabs[name][1]}」`), true)}。`]
        : [`Click the ${en} tab at the side of that window.`, `点击这个窗口侧边的「${zh}」标签页。`],
      [['Click the name of every collapsed group so that its rows show.', '点击每个收起的分组名，让下面的条目显示出来。']])
  },
  expand_quests: () => ({goal: ['Show all quests in the quest log', '显示任务日志里的所有任务'], steps: [['Open the Quest Log.', '打开「任务日志」。'],
    ['Click every zone name whose quests are hidden, so that they show.', '点击每个收起的地区名，让任务显示出来。']], wait: now, worked: askAgain}),
  other_spec: () => ({goal: ['Read your second talent set', '读取你的第二套天赋'], steps: [
    ['Leave combat. Click the Talents button in the row of small menu buttons.', '先脱离战斗。点击屏幕上那排小菜单按钮里的「天赋」。'],
    ['Click the tab of the set you are not using, Primary or Secondary, then click Activate.', '点击没在用的那一套，「主要」或「次要」，再点击「启用」。'],
    ['Wait 10 seconds, then switch back the same way.', '等 10 秒，再用同样的方法换回来。']], wait: now, worked: askAgain}),
  pet: () => ({goal: ['Read your pet', '读取你的宠物'], steps: [['Summon your pet and leave combat.', '召唤你的宠物，脱离战斗。']], wait: minute, worked: askAgain}),
  beast_training: () => ({goal: ['Read the pet abilities you have learned', '读取你学会的宠物技能'], steps: [['Summon your pet and leave combat.', '召唤你的宠物，脱离战斗。'],
    ['Click the Spellbook button in the row of small menu buttons.', '点击屏幕上那排小菜单按钮里的「法术书」。'],
    ['Find Beast Training and click it. A window opens with your pet’s abilities.', '找到「训练野兽」并点击，会打开一个列出宠物技能的窗口。'],
    ['Click Filters in that window. Available, Unavailable and Already Known must all be ticked.', '点击那个窗口里的「过滤器」。「可用」「不可用」「已经学会」都要勾选。'],
    ['You do not have to train anything. Wait until the names show, keep the window open for 5 more seconds, then close it.', '不用训练任何技能。等技能名字显示出来，再等 5 秒，然后关掉窗口。']], wait: now, worked: askAgain}),
  played: () => ({goal: ['Read your time played', '读取游戏时间'], steps: [['Press Enter, type /played and press Enter again.', '按回车，输入 /played，再按回车。']],
    wait: now, worked: ['The chat shows your total time played. Ask again.', '聊天框会显示总游戏时间。再问一次。']}),
  combat_log: () => ({goal: ['Record your next fights', '记录接下来的战斗'], steps: [
    ['Before the next boss, press Enter, type /combatlog and press Enter again.', '打下一个首领之前，按回车，输入 /combatlog，再按回车。'],
    ['The chat must say “Combat being logged to Logs/WoWCombatLog”. If it says “Combat logging disabled.”, type it once more.', '聊天框要显示「战斗记录保存在Logs/WoWCombatLog中」。如果显示「战斗记录已被禁止。」，再输入一次。'],
    ['Stay in the dungeon or raid until the fight is over.', '战斗结束前不要离开副本。']], wait: ['A few minutes after the fight.', '战斗结束后几分钟。'], worked: ['Ask about that fight.', '问一问那场战斗。']}),
  advanced_log: () => ({goal: ['Record mana in the combat log', '在战斗记录里保存法力值'], steps: [['Press Esc and click Options.', '按 Esc，点击「设置选项」。'],
    ['Open Network, under System in the list on the left.', '打开左侧列表里「系统」下面的「网络」。'], ['Tick Advanced Combat Logging and close the window.', '勾选「高级战斗日志」，关闭窗口。']],
  wait: ['None. It counts from the next fight.', '不用等，从下一场战斗开始记录。'], worked: ['The box stays ticked. Ask again after the next boss.', '勾选保留着就成功了。打完下一个首领再问一次。']}),
  damage_meter: () => ({goal: ['Turn on the game’s damage meter', '打开游戏自带的伤害统计'], steps: [['Leave combat. Press Esc and click Options.', '先脱离战斗。按 Esc，点击「设置选项」。'],
    ['Click Advanced Options in the list on the left.', '点击左侧列表里的「高级选项」。'],
    ['Under Damage Meter, tick Enable Damage Meter, then close the window.', '在「伤害统计」下面勾选「启用伤害统计」，关闭窗口。']],
  wait: ['None. It counts from the next fight.', '不用等，从下一场战斗开始统计。'], worked: ['The box stays ticked.', '勾选保留着就成功了。']}),
  boss_fight: () => ({goal: ['Record a boss fight', '记录一场首领战'], steps: [['Fight a boss in a dungeon or raid with the ForeverLink desktop app running.', '保持 ForeverLink 客户端运行，在地下城或团队副本里打一个首领。'],
    ['Stay inside until the fight is over.', '战斗结束前不要离开副本。']], wait: ['A few minutes after the fight.', '战斗结束后几分钟。'], worked: ['Ask about that fight.', '问一问那场战斗。']}),
  mob_fight: () => ({goal: ['Record ordinary fights', '记录打小怪的战斗'], steps: [
    ['Kill about 5 creatures of your level one way, then about 5 the other way. Leave combat between them for 2 seconds.', '用一种打法杀大约 5 只同等级的怪，再用另一种打法杀大约 5 只。每只之间脱离战斗 2 秒。']],
    wait: ['Up to 5 minutes after the last fight.', '最后一场打完后最多 5 分钟。'], worked: ['Ask which way was faster.', '问一问哪种打法更快。']}),
  dungeon: () => ({goal: ['Record a dungeon visit', '记录一次地下城'], steps: [['Enter a dungeon with this character, play it, then leave it.', '用这个角色进入一个地下城，打完后离开。'], reload], wait: saved, worked: askAgain}),
  play: () => ({goal: ['Start the record of your play', '开始记录你的游玩'], steps: [['Keep ForeverLink on and play as usual: fight, loot and hand in quests.', '开着 ForeverLink，像平常一样玩：打怪、拾取、交任务。'],
    ['Leave combat. There is nothing to open or to set.', '脱离战斗。不用打开或设置任何东西。']], wait: ['After about 10 minutes of play.', '玩大约 10 分钟以后。'], worked: ['Ask again. Play from before the install cannot be recovered.', '再问一次。安装之前的记录找不回来。']}),
  ledger: () => ({goal: ['Let Journalator record gold', '让 Journalator 记录金币'], steps: [['Sell an item to any vendor, or loot some coins.', '把一件物品卖给任意商人，或拾取一些钱币。'], reload], wait: saved, worked: askAgain}),
  attune: () => ({goal: ['Let Attune record your progress', '让 Attune 记录你的进度'], steps: [['Press Enter, type /attune and press Enter again. Attune’s window opens.', '按回车，输入 /attune，再按回车，会打开 Attune 的窗口。'], ['Close it.', '关掉它。'], reload], wait: saved, worked: askAgain}),
  gear_library: () => ({goal: ['Load the gear lists of DungeonsForever', '载入无限副本手册的装备数据'], steps: [['Leave combat. Press Enter, type /df and press Enter again.', '先脱离战斗。按回车，输入 /df，再按回车。'],
    ['Click Gear Library in that window and wait until the gear shows.', '点击窗口里的「装备库」，等装备显示出来。']], wait: minute, worked: askAgain}),
  reload: () => ({goal: ['Let the addon read this again', '让插件重新读取'], steps: [['Leave combat.', '先脱离战斗。'], reload, ['Stay logged in and out of combat for 1 minute.', '保持在线，1 分钟内不要进入战斗。']],
    wait: minute, worked: askAgain}),
  save: () => ({goal: ['Let the game save your data', '让游戏保存你的数据'], steps: [reload], wait: saved, worked: askAgain}),
}
export const procedureIds = Object.keys(PROCEDURES)

// Cloud adds this when the game is not running on the computer the AI reads and a second one may be in use.
// Asked about the connection, the link is the answer, not a footnote.
export const otherComputerNotice = (link, minutes, zh, asked = false) => asked ? zh
  ? `如果玩家在另一台电脑上玩，解决办法就是这个链接。先给出完整链接，再说别的，不要让玩家排查或重新配对：「在你现在玩的电脑上打开这个链接，点「在这台电脑上批准」，我就能读取它：${link} 」链接只能用一次，${minutes} 分钟内有效。`
  : `If the player is on another computer, this link is the fix. Give it whole and first, before anything else, and do not send them troubleshooting or pairing again: “Open this link on the computer you play on now and click Approve on this computer. Then I can read it: ${link} ” The link works once, for ${minutes} minutes.`
  : zh
  ? `在回答末尾用一句话告诉玩家，并给出完整链接：「正在另一台电脑上玩？在那台电脑上打开这个链接，我也能读取它：${link} 」链接只能用一次，${minutes} 分钟内有效。这段对话里只说一次。`
  : `End the answer with this one sentence and the whole link: “Playing on another computer? Open this link on it and I can read it too: ${link} ” The link works once, for ${minutes} minutes. Say this only once in a conversation.`

// The name comes from another computer, whose owner could be anyone. Only what a character name can look like is shown.
export function computerName(value) {
  const name = typeof value === 'string' ? value.normalize('NFC').trim() : ''
  return name.length <= 32 && /^[\p{L}\p{M}'’-]+(?: [\p{L}\p{M}'’-]+){0,2}$/u.test(name) ? name : null
}
const playing = (name, zh) => name ? zh ? `正在玩「${name}」的电脑` : `computer playing “${name}”` : zh ? '一台电脑' : 'computer'

export const answeredFromNotice = (name, zh) => zh
  ? `数据来自玩家关联的另一台电脑${name ? `，角色「${name}」` : ''}。回答时说明是哪个角色。`
  : `This data is from another computer the player linked${name ? `, playing “${name}”` : ''}. Name the character in the answer.`

export const computerAddedNotice = (name, link, zh) => zh
  ? `告诉玩家一次，并给出完整链接：「我现在也能读取${name ? playing(name, true) : '新关联的一台电脑'}。不是你的？在这里解除关联：${link} 」`
  : `Tell the player once, with the whole link: “I can now also read a ${playing(name)}. Not yours? Remove it here: ${link} ”`

export const linkedComputerNotice = (name, link, zh) => zh
  ? `也能读取${playing(name, true)}。解除关联：${link}`
  : `Also reads a ${playing(name)}. Remove it: ${link}`

export const readerNotice = (since, link, zh) => zh
  ? `另一台电脑上的 AI 应用能读取这台电脑（${since} 关联）。解除关联：${link}`
  : `AI apps on another computer can read this one (linked ${since}). Remove that: ${link}`

// Adds what a linked computer changes to a finished answer: after the steps the player needs, before the data.
export function withNotices(result, notices) {
  if (!result || result.isError || !Object.keys(notices).length) return result
  const place = ({notLive, playerSteps, ...rest}) => ({...(notLive ? {notLive} : {}), ...(playerSteps ? {playerSteps} : {}), ...notices, ...rest})
  const [first, ...others] = result.content ?? []
  let text
  try { text = JSON.parse(first.text) } catch { /* Not every answer is JSON. */ }
  const content = text && typeof text === 'object' && !Array.isArray(text)
    ? [{...first, text: JSON.stringify(place(text))}, ...others]
    : [...(result.content ?? []), {type: 'text', text: JSON.stringify(notices)}]
  return {...result, content, ...(result.structuredContent ? {structuredContent: place(result.structuredContent)} : {})}
}

const TELL = 'The player may be a complete beginner. Without being asked, give these steps in your answer: every step, in order, once, in the player’s language, with the wait and how to tell it worked. ' +
  'Then invite the player to ask again. Skip only what the question does not need.'
const BUTTONS = ' Button names are English. lang zh gives the Chinese ones.'

export function procedure(id, names = [], zh = false) {
  const {goal, steps, wait, worked} = PROCEDURES[id](names)
  const say = text => text[zh ? 1 : 0]
  return {id, ...(names.length ? {about: names} : {}), goal: say(goal), steps: steps.map(say), wait: say(wait), worked: say(worked)}
}

// An answer without a mark is returned as it is. A finished answer that is built into another one keeps its steps.
// first names a procedure that comes before any other, such as the login of a character that never sent anything.
export function withPlayerSteps(data, lang, first) {
  const found = new Map()
  let marked = false
  const text = value => {
    if (!value.includes(OPEN) && !value.includes(CLOSE)) return value
    marked = true
    for (const [, mark] of value.matchAll(MARK)) {
      const [, id, name] = /^(\w+)(?::(.*))?$/s.exec(mark) ?? []
      if (!Object.hasOwn(PROCEDURES, id ?? '')) continue
      const names = found.get(id) ?? found.set(id, new Set()).get(id)
      if (name) names.add(name.slice(0, 60))
    }
    return plain(value)
  }
  const walk = value => {
    if (typeof value === 'string') return text(value)
    if (!value || typeof value !== 'object') return value
    if (Array.isArray(value)) {
      const rows = value.map(walk)
      return rows.some((row, i) => row !== value[i]) ? rows : value
    }
    let copy
    for (const [key, row] of Object.entries(value)) {
      const next = walk(row)
      if (next !== row) (copy ??= {...value})[key] = next
    }
    return copy ?? value
  }
  const clean = walk(data)
  if (!marked) return data
  // Nobody can open a window for the sample character.
  if (clean.demo) return clean
  if (first && found.size) found.set(first, new Set())
  // What must be repeated anyway: a login after new files, or a read after a restart, already does these.
  if (found.has('helper_install')) for (const id of ['helper_update', 'helper_restart', 'helper_reinstall', 'login', 'first_save', 'choose_account', 'update_addon', 'reload', 'save']) found.delete(id)
  if (found.has('first_save')) for (const id of ['login', 'reload', 'save']) found.delete(id)
  if (found.has('helper_update')) for (const id of ['helper_restart', 'helper_reinstall', 'login', 'update_addon', 'restart_game', 'reload', 'save']) found.delete(id)
  if (['login', 'helper_restart', 'update_addon', 'restart_game'].some(id => found.has(id))) found.delete('reload')
  if (found.has('update_addon')) found.delete('restart_game')
  if (found.has('helper_restart')) found.delete('login'), found.delete('save')
  if (found.has('reload')) found.delete('save')
  const {notLive, playerSteps: before, ...rest} = clean
  const kept = []
  for (const row of before?.procedures ?? []) {
    if (found.has(row.id)) for (const name of row.about ?? []) found.get(row.id).add(name)
    else kept.push(row)
  }
  const order = row => procedureIds.indexOf(row.id)
  const procedures = [...kept, ...[...found].map(([id, names]) => procedure(id, [...names], lang === 'zh'))].sort((a, b) => order(a) - order(b))
  return {...(notLive ? {notLive} : {}), ...(procedures.length ? {playerSteps: {tell: TELL + (lang === 'zh' ? '' : BUTTONS), procedures}} : {}), ...rest}
}

// For an answer that would lose data to the size limit: the same steps without the words around them.
export const briefSteps = out => ({...out, playerSteps: {tell: 'Unasked, give the player every step in their language, then invite them to ask again.',
  procedures: out.playerSteps.procedures.map(({id, about, steps}) => ({id, ...(about ? {about} : {}), steps}))}})

// Another source answered after all, so its steps are no longer needed.
export function withoutSteps(out, unneeded, lang) {
  const {playerSteps, ...rest} = out
  if (!playerSteps) return out
  const procedures = playerSteps.procedures.flatMap(row => {
    const left = (row.about ?? ['']).filter(name => !unneeded.includes(row.id) && !unneeded.includes(row.id + ':' + name))
    return !left.length ? [] : row.about && left.length < row.about.length ? [procedure(row.id, left, lang === 'zh')] : [row]
  })
  return procedures.length ? {...out, playerSteps: {...playerSteps, procedures}} : rest
}

// A panel the loaded addon should have read. Without any record of a login, that login comes first.
export const readAgain = c => steps(Object.values(c?.sections ?? {}).some(Boolean) ? 'reload' : 'login')
// A field that the last read left out. If that read is from the current login, the game did not offer it.
export const nextRead = (c, kind) => c?.sections?.[kind]?.eventTime >= c?.client?.eventTime
  ? '. The read of this login did not have it, so there is nothing for the player to do now' : readAgain(c)
// What an older addon cannot read. An unknown version is no reason to update: the addon has not reported at all.
export const newerAddon = (version, min, more = '') => version ? `ForeverLink addon ${min}+${more} (update the addon, then restart the game)` + steps('update_addon')
  : `a login with ForeverLink addon ${min}+${more}. The addon version is not known yet` + steps('login')
