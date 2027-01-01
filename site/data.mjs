import catalog from '../data/data-catalog.json' with {type: 'json'}
import {offeredHelper} from '../server/helper-offer.mjs'
import {latestAddon} from '../server/player-steps.mjs'

// Where the addon is listed.
export const LISTINGS = {
  curseforge: 'https://www.curseforge.com/wow/addons/foreverlink',
  wago: 'https://addons.wago.io/addons/foreverlink',
  wowinterface: 'https://www.wowinterface.com/downloads/info27374-ForeverLink.html',
}
export const dataTitle = ['What ForeverLink reads', 'ForeverLink 会读取什么']
export const dataDescription = [
  'See which WoW Forever records sync, what stays on your computer, what optional addons add and how to update or remove ForeverLink.',
  '了解 ForeverLink 会同步哪些《魔兽世界：无限》角色数据，哪些只留在本机，其他插件能提供哪些资料，以及如何更新或卸载客户端和插件。',
]

export function versions(zh) {
  return zh ? `最新版 · 客户端 ${offeredHelper} · 插件 ${latestAddon}` : `Latest · Desktop app ${offeredHelper} · Addon ${latestAddon}`
}

export function dataBody(zh) {
  const i = zh ? 1 : 0
  const prefix = zh ? '/zh' : ''
  const label = a => zh && a.nameZh ? a.nameZh : a.name
  const byId = new Map(catalog.addons.map(a => [a.id, a]))
  const groups = catalog.groups.filter(g => g.rows[0].sent !== 'never')
  const local = catalog.groups.filter(g => g.rows[0].sent === 'never')
  const row = r => `<div class="record"><dt>${r.name[i]}${r.addon ? `<a href="#addon-${r.addon}">${label(byId.get(r.addon))}</a>` : ''}</dt>
    <dd>${r.what[i]}${r.sent === 'not_in_china' ? ` ${zh ? '部分地区不发送。' : 'Not sent in every region.'}` : ''}
    ${r.how ? `<p>${r.how[i]}</p>` : ''}</dd></div>`
  const links = [['records', zh ? '同步内容' : 'Synced data'], ['addons', zh ? '支持的插件' : 'Supported addons'],
    ['local', zh ? '仅限本机' : 'Local only'], ['updates', zh ? '更新' : 'Updates'], ['removal', zh ? '启动与卸载' : 'Startup and removal']]
  const exe = `<a href="/download/windows">ForeverLinkSetup.exe</a>`
  const dmg = `<a href="${prefix}/download/mac/start">ForeverLink-macos.dmg</a>`
  const curseforge = `<a href="${LISTINGS.curseforge}" rel="noopener">CurseForge</a>`
  const installer = os => `<a class="os" href="${prefix}/download/${os}/start">${os === 'mac' ? 'Mac' : 'Windows'}</a>`
  return `<main class="wrap catalog">
    <h1>${dataTitle[i]}</h1>
    <p class="catalog-intro">${zh
      ? '插件把角色记录写入游戏文件。ForeverLink 客户端从中选出当前角色的数据，发送到 ForeverLink Cloud。ChatGPT 或你连接的其他 AI 应用只能读取它们请求的结果。'
      : 'The addon records your character in game files. The ForeverLink desktop app sends selected records to ForeverLink Cloud. ChatGPT and other AI apps you connect receive the results they request.'}</p>
    <nav aria-label="${zh ? '本页目录' : 'On this page'}">${links.map(([id, name]) => `<a href="#${id}">${name}</a>`).join('')}</nav>
    <section id="records"><h2>${zh ? '数据何时同步' : 'When data syncs'}</h2>
      <p>${zh
        ? '游戏运行时，AI 提问会触发读取。连接中断时，客户端会定期发送变动，退出游戏时也会发送。其他插件的存档要等游戏保存后才能读取。'
        : 'During play, a question can trigger a fresh read. If the connection drops, the desktop app sends changes periodically and when WoW closes. Other addons’ saved records become available after WoW saves them.'}</p>
      <p>${zh
        ? '通常会自动记录。需要操作的项目会列出具体做法。每项都有自己的读取时间，打开银行前看到的可能还是上次的库存。'
        : 'Most reads are automatic. Where a visit or action is needed, it appears below the record. Each capture has its own time, so bank contents can still reflect your last visit.'}</p>
      <div class="record-groups">${groups.map((g, n) => `<details${n === 0 ? ' open' : ''}><summary>${g.name[i]}</summary><dl>${g.rows.map(row).join('')}</dl></details>`).join('')}</div>
    </section>
    <section id="addons"><h2>${zh ? '其他插件能提供什么' : 'What other addons add'}</h2>
      <p>${zh ? '这些插件都可选。游戏自带的伤害统计无需另装插件。' : 'All of these are optional. The game’s built-in damage meter needs no extra addon.'}</p>
      <table><thead><tr><th scope="col">${zh ? '插件' : 'Addon'}</th><th scope="col">${zh ? '额外数据' : 'Extra data'}</th></tr></thead>
        <tbody>${catalog.addons.map(a => `<tr id="addon-${a.id}"><th scope="row"><a href="${a.url}">${label(a)}</a></th><td>${a.adds[i]}</td></tr>`).join('')}</tbody></table>
    </section>
    <section id="local">${local.map(g => `<h2>${g.name[i]}</h2><dl>${g.rows.map(row).join('')}</dl>`).join('')}
      <p>${zh ? '同步记录会标明提供数据的插件和保存时间。' : 'Synced records can identify the addon that supplied them and when it saved them.'}
        <a href="${zh ? '/zh/privacy' : 'https://mcp.wowforeverlink.com/privacy'}">${zh ? '隐私政策' : 'Privacy policy'} →</a></p>
    </section>
    <section id="updates"><h2>${zh ? '如何更新' : 'How to update'}</h2>
      <p class="release-line">${versions(zh)}</p>
      <p><a href="${prefix}/changes">${zh ? '更新内容' : 'What changed'} →</a></p>
      <p>${zh ? '有新版时，客户端主页会提醒你，点了才会更新。先完全退出游戏。打开桌面上的 ForeverLink（旧版叫 ForeverLink Pairing），点击「更新」，游戏插件会一起更新。如果没有这个按钮，请按下面的方法安装一次。' : 'The desktop app’s home page tells you about a new version and updates only when you click. Quit WoW completely. Open ForeverLink (formerly ForeverLink Pairing) on your desktop and click Update. The addon is updated too. If there’s no Update button, use the installer below once.'}</p>
      <dl><div class="record"><dt>${installer('windows')}</dt><dd>${zh ? `下载并打开 ${exe}，点击「更新」。` : `Download and open ${exe}, then click Update.`}</dd></div>
      <div class="record"><dt>${installer('mac')}</dt><dd>${zh ? `先关掉 ForeverLink 窗口。下载并打开 ${dmg}，把 ForeverLink 拖进「应用程序」，系统询问时选「替换」，再从那里打开。` : `Close the ForeverLink window first. Download and open ${dmg}, drag ForeverLink to Applications, choose Replace if macOS asks, then open it from there.`}</dd></div>
      <div class="record"><dt>${zh ? '只更新插件' : 'Addon only'}</dt><dd>${curseforge} → World of Warcraft → Forever → ForeverLink → ${zh ? '更新' : 'Update'}
        <br>${zh ? '也可以从这里下载：' : 'Also on '}<a href="${LISTINGS.wago}" rel="noopener">Wago</a>${zh ? '、' : ' and '}<a href="${LISTINGS.wowinterface}" rel="noopener">WoWInterface</a>${zh ? '。' : '.'}</dd></div></dl>
      <p>${zh ? '重新启动游戏，登录你的角色。' : 'Reopen WoW and log in to your character.'}</p>
    </section>
    <section id="removal"><h2>${links.at(-1)[1]}</h2>
      <p>${zh ? '登录电脑时，Windows 的「Forever MCP Companion」计划任务或 Mac 的登录启动项会启动 ForeverLink 客户端。它在后台等待游戏记录，意外退出后会重新启动。插件只在游戏中运行。'
        : 'At sign-in, the Forever MCP Companion task on Windows or a login agent on Mac starts the ForeverLink desktop app. It waits for game records in the background and can restart after it stops. The addon runs only in WoW.'}</p>
      <p>${zh ? '要停止某个 AI 应用的访问，在该应用的连接设置中断开 ForeverLink。' : 'To end access for one AI app, disconnect ForeverLink in that app’s connection settings.'}</p>
      <p>${zh ? '卸载不会删除云端数据。若要删除云端账号，请先在 ForeverLink 中选择删除云端账号并确认。' : 'Uninstalling leaves cloud data in place. To erase it, first choose cloud account deletion in ForeverLink and confirm.'}</p>
      <p>${zh ? '卸载前先退出游戏。窗口里可以勾选一起移除插件。' : 'Quit WoW before you uninstall. You can tick a box to remove the addon too.'}</p>
      <dl><div class="record"><dt>Windows</dt><dd>${zh ? '设置 → 应用 → ForeverLink → 卸载' : 'Settings → Apps → ForeverLink → Uninstall'}</dd></div>
      <div class="record"><dt>Mac</dt><dd>${zh ? '打开 ForeverLink → 帮助 → 开机启动和卸载 → 如何卸载 ForeverLink → 卸载' : 'Open ForeverLink → Help → Startup and removal → How to remove ForeverLink → Remove'}</dd></div>
      <div class="record"><dt>${zh ? '只移除插件' : 'Addon only'}</dt><dd>${zh ? `在 ${curseforge} 中选中 ForeverLink 并卸载，或从游戏的 Interface → AddOns 中删除 ForeverLink 文件夹。` : `Uninstall ForeverLink in ${curseforge} or delete its folder under Interface → AddOns in WoW.`}</dd></div></dl>
      <p>${zh ? '本机的存档、备份和已发送给 AI 的副本可能仍然保留。' : 'Local saves, backups and copies already sent to AI apps may remain.'}</p>
      <a class="addon-link" href="mailto:support@wowforeverlink.com">${zh ? '邮件反馈' : 'Email feedback'} →</a>
    </section>
  </main>`
}
