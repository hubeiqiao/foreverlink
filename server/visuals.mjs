import {recordedGold} from './histories.mjs'

// What an answer can show as a picture. Every chart has its final values, so the AI draws or prints them and calculates
// nothing. An answer whose point is one number gets none (docs/DATA.md, "Charts and tables").
export const HINT = 'Draw each chart in this answer without being asked, above the text, with the chart or visualization feature of this app (ChatGPT and Claude have one). Do not replace a chart with a table, emoji or an offer to draw it. Print a table only in an app that cannot draw. Values are final. A missing day has no record: leave a gap, never zero.'
const ROWS = 31
export const gold = copper => Math.round(copper / 100) / 100
const known = Number.isFinite
export const chart = (as, title, columns, rows, least = 3) => rows.length >= least ? [{as, title, columns, rows: rows.slice(-ROWS)}] : []
// Bars that are all full say nothing.
const unfinished = rows => rows.some(([, have, of]) => have < of) ? rows : []
const day = value => String(value).slice(0, 10)

const views = {
  character(out, t) {
    if (out.progress?.places) {
      const xp = out.progress.places.filter(row => row.place && known(row.xpPerActiveHour) && row.xpPerActiveHour > 0)
      const coins = out.progress.places.filter(row => row.place && known(row.copperPerActiveHour))
      return xp.length > 1 ? chart('bar', t('每小时经验', 'Experience per hour'), [t('地点', 'place'), t('经验', 'XP')], xp.map(row => [row.place, row.xpPerActiveHour]), 2)
        : chart('bar', t('每小时金币', 'Gold per hour'), [t('地点', 'place'), t('金', 'gold')], coins.map(row => [row.place, gold(row.copperPerActiveHour)]), 2)
    }
    if (Array.isArray(out.skills?.professions)) return chart('progress', t('专业技能', 'Professions'), [t('专业', 'profession'), t('当前', 'have'), t('上限', 'of')],
      unfinished(out.skills.professions.filter(row => row.max > 0).map(row => [row.skill, row.rank, row.max])), 2)
    return []
  },
  price_history(out, t) {
    const houses = {faction: t('阵营拍卖行', 'faction house'), neutral: t('中立拍卖行', 'neutral house')}
    return Object.entries(out.series ?? {}).filter(([house]) => houses[house]).flatMap(([house, {days, scans}]) => {
      const title = t('最低价：', 'Lowest price: ') + houses[house]
      const daily = chart('line', title, [t('日期', 'day'), t('金', 'gold')], days.filter(row => row.lowest > 0).map(row => [day(row.day), gold(row.lowest)]))
      // Too few days for a line: draw the scans within them.
      return daily.length ? daily : chart('line', title, [t('扫描时间（UTC）', 'scan (UTC)'), t('金', 'gold')],
        (scans?.rows ?? []).filter(([, lowest]) => lowest > 0).map(([at, lowest]) => [at.slice(0, 16).replace('T', ' '), gold(lowest)]))
    })
  },
  income(out, t, c, now) {
    // Journalator counts more than the addon's own ledger. Never draw the two together.
    const daily = Array.isArray(out.by_day) && out.by_day.length ? [...out.by_day].reverse().filter(row => known(row.net_copper)).map(row => [day(row.day), gold(row.net_copper)]) : goldByDay(c, now)
    return chart('bar', t('每日净收入', 'Net gold per day'), [t('日期', 'day'), t('金', 'gold')], daily)
  },
  net_worth(out, t) {
    const parts = [[t('现金', 'cash'), out.cash_copper], [t('邮箱金币', 'mail gold'), out.mail_gold_copper], [t('在售拍卖', 'auctions'), out.auctions_copper], [t('物品', 'items'), out.inventory_copper]].filter(([, copper]) => copper > 0)
    return chart('bar', t('资产构成', 'Net worth by part'), [t('部分', 'part'), t('金', 'gold')], parts.map(([name, copper]) => [name, gold(copper)]), 2)
  },
  farm_report(out, t) {
    return chart('bar', t('每小时金币', 'Gold per hour'), [t('地点', 'place'), t('按拍卖价', 'auction value'), t('按商店价', 'vendor value')],
      (out.zones ?? []).filter(row => known(row.goldPerHour?.ah) && known(row.goldPerHour.vendor)).map(row => [row.instance ?? row.zone ?? row.map, row.goldPerHour.ah, row.goldPerHour.vendor]).filter(([place]) => place), 2)
  },
  reputation(out, t) {
    // The factions closest to their next rank. The others stay in the list.
    const rows = (out.factions ?? []).filter(row => row.progress?.need > 0 && row.progress.have > 0 && row.progress.toNext > 0 && !row.inactive)
      .sort((a, b) => b.progress.have / b.progress.need - a.progress.have / a.progress.need).slice(0, 10)
    return chart('progress', t('离下一级声望最近', 'Closest to the next rank'), [t('阵营', 'faction'), t('当前等级', 'rank'), t('当前', 'have'), t('需要', 'of')],
      rows.map(row => [row.faction, row.standing, row.progress.have, row.progress.need]))
  },
  attunements(out, t) {
    const rows = (out.attunements ?? []).filter(row => row.percent > 0 && row.percent < 100).slice(0, 10)
    return chart('progress', t('开门任务进度（Attune 插件，步骤未经无限服验证）', 'Attunement progress (Attune addon, steps unverified for Forever)'), [t('名称', 'name'), '%'], rows.map(row => [row.name, row.percent]), 2)
  },
  pvp_status(out, t) {
    return chart('bar', t('每小时荣誉', 'Honor per hour'), [t('战场', 'battleground'), t('荣誉', 'honor'), t('场数', 'matches')],
      (out.battlegrounds?.perMap ?? []).filter(row => row.map && known(row.honorPerHour)).map(row => [row.map, row.honorPerHour, row.matches]), 2)
  },
  my_combat(out, t) {
    // Attempts at the boss of the newest wipe. Health is comparable only for one boss alone.
    const wipes = (out.encounters ?? []).filter(row => row.bossHealthAtWipe?.length === 1)
    const rows = wipes.filter(row => row.id === wipes[0].id && row.difficulty === wipes[0].difficulty).reverse()
    return chart('line', t('每次灭团时首领剩余血量：', 'Boss health left at each wipe: ') + (wipes[0]?.encounter ?? ''), [t('灭团时间（UTC）', 'wipe (UTC)'), '%'],
      rows.map(row => [new Date(row.eventTime * 1000).toISOString().slice(0, 16).replace('T', ' '), row.bossHealthAtWipe[0].remainingPct]))
  },
  professions(out, t) {
    return chart('progress', t('专业技能', 'Professions'), [t('专业', 'profession'), t('当前', 'have'), t('上限', 'of')],
      unfinished((Array.isArray(out.skills?.list) ? out.skills.list : []).filter(row => row.max > 0).map(row => [row.name, row.rank, row.max])), 2)
  },
}

// The addon's ledger adds up one row per saved file and day.
export function goldByDay(c, now, days = 30) {
  if (!recordedGold(c, now, days)?.days) return []
  const totals = new Map()
  for (const row of c.sections.timeLedger.data.gold) if ((row[0] + 1) * 86400 > now - days * 86400) totals.set(row[0], (totals.get(row[0]) ?? 0) + row[8])
  return [...totals].sort((a, b) => a[0] - b[0]).map(([at, copper]) => [new Date(at * 86400000).toISOString().slice(0, 10), gold(copper)])
}

// Every craft that pays, as bars in the order of the table. Coins come as text there ("1g2s3c").
const silver = text => {
  const [, minus, g = 0, s = 0, c = 0] = /^(-?)(?:(\d+)g)?(?:(\d+)s)?(?:(\d+)c)?$/.exec(text) ?? []
  return Math.round((g * 100 + +s + c / 100) * 10) / (minus ? -10 : 10)
}
export function makeChart(list, lang) {
  if (!list) return
  const t = (zh, en) => lang === 'zh' ? zh : en, at = name => list.columns.indexOf(name)
  const houses = {faction: t('阵营', 'faction'), neutral: t('中立', 'neutral')}
  const [name, house, net, daily, sales, make] = ['name', 'house', 'netPerUnit', 'profitPerDay', 'unitsPerDay', 'make'].map(at)
  const charts = chart('bar', t('现在做了能赚的', 'Crafts that pay now'), [t('物品', 'item'), t('每天约赚（银）', 'silver a day'), t('每个净赚（银）', 'net each (silver)'), t('你每天约能卖几个', 'you can sell a day'), t('今天做几个', 'make today'), t('挂哪边', 'house')],
    list.rows.slice(0, 12).filter(row => row[daily] !== '?').map(row => [row[name], silver(row[daily]), silver(row[net]), row[sales], row[make], houses[row[house]] ?? row[house]]))
  return charts.length ? {hint: HINT, charts} : undefined
}

// Charts for the first page only. Later pages carry more rows of the same answer.
export function visualFor(name, out, c, args, now) {
  if (!Object.hasOwn(views, name) || args.offset > 0) return
  const charts = views[name](out, (zh, en) => args.lang === 'zh' ? zh : en, c, now)
  return charts.length ? {hint: HINT, charts} : undefined
}
