// Data the addon starts to record must be named on both privacy pages in the same change.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {historySections} from '../server/history-schema.mjs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const en = read('cloud/privacy.html'), zh = read('site/privacy-zh.mjs')

// The words on each page that name what a play record holds. Add a row here, and the sentence there, for a new record.
const NAMED = {
  vendors: [/vendors whose window you open/, /打开过窗口的商人/],
  bossHealth: [/health bosses had left/, /首领的剩余血量/],
  timeLedger: [/how long you played/, /在线和离开时间/],
  lootLedger: [/creatures you looted/, /拾取过的怪物/],
}
test('every play record is named on both privacy pages', () => {
  assert.deepEqual(Object.keys(NAMED).sort(), Object.keys(historySections).sort())
  for (const [key, [english, chinese]] of Object.entries(NAMED)) {
    assert.match(en, english, key)
    assert.match(zh, chinese, key)
  }
})
test('slots, scanned gear and failed reads are named too', () => {
  for (const [english, chinese] of [[/bag or bank slot/, /背包或银行的哪一格/], [/gear listed in your own auction house scans/, /扫描拍卖行时列出的装备/],
    [/items on your key ring/, /钥匙链里的物品/], [/how many item requests that took/, /请求了多少次物品数据/],
    [/could not be read/, /读取失败/], [/counts its own chat suggestions/, /统计它自己在聊天里的提醒/],
    [/your own boss fights/, /你自己的首领战/], [/your ordinary fights/, /以外的普通战斗/], [/each of your recipes requires/, /每个配方需要的/],
    [/whether that meter is on/, /伤害统计是否开启/], [/how far reading that gear got/, /装备读取到哪一步/],
    [/each of your full scans are kept for seven days/, /每次完整扫描里各物品的最低价和件数保存七天/],
    [/recent logins with a character began and ended/, /最近几次登录某个角色的开始和结束时间/], [/wow\.zamimg\.com/, /wow\.zamimg\.com/],
    [/last compared each kind of data with the game/, /上次把每类数据和游戏核对的时间/],
    [/one small daily record per character/, /每个角色保存一份很小的每日记录/]]) {
    assert.match(en, english)
    assert.match(zh, chinese)
  }
})
test('both pages cover the same addon versions and carry the same date', () => {
  const versions = page => [...page.matchAll(/0\.4\.\d+/g)].map(m => m[0])
  assert.deepEqual(versions(zh), versions(en))
  const [, month, day, year] = en.match(/Effective (\w+) (\d+), (\d+)\./)
  const at = new Date(`${month} ${day}, ${year} UTC`)
  assert.ok(zh.includes(`生效日期：${year} 年 ${at.getUTCMonth() + 1} 月 ${day} 日`))
})
test('both policies explain optional sources, sync diagnostics and the local filters', () => {
  for (const [english, chinese] of [[/hashed character ID/, /哈希角色标识/], [/desktop app version/, /客户端版本/], [/installed addon list/, /已安装插件列表/],
    [/account-wide.*posting/i, /账号范围.*上架/], [/raw SavedVariables/, /原始 SavedVariables/],
    [/trade partner names/, /交易对象的名字/], [/macro text/, /宏文字/], [/player GUIDs/, /玩家 GUID/],
    [/mail sender names/, /邮件发件人名字/], [/unrelated character captures/, /无关角色的数据/]]) {
    assert.ok(english.test(en), String(english))
    assert.ok(chinese.test(zh), String(chinese))
  }
})
