import {steps} from './player-steps.mjs'

const DAY = 86400

// The totals that the addon counted itself. Released helpers cannot match the rows of current Journalator versions.
function addonLedger(c, now) {
  const row = c?.sections?.ledgerDays
  if (!row || !(row.eventTime > now - 30 * DAY) || c.unavailable?.ledgerDays?.eventTime >= row.eventTime) return null
  const {from, recorded, days} = row.data
  const first = Math.floor(now / DAY) - 29
  return {at: row.eventTime, from: Math.max(from, first * DAY), recorded, unread: row.data.unread, whole: from <= first * DAY,
    days: days.filter(d => d.day >= first && d.day * DAY <= now)}
}

// One source per answer, never the sum of both. The helper's entries carry more detail, so they win when they are complete.
export function ledgerView({ctx, c, now}) {
  const {ledger, saved_at} = ctx
  const entries = (ledger?.entries || []).filter(e => e.t >= now - 30 * DAY && e.t <= now).sort((a, b) => a.t - b.t)
  const helper = !!ledger && !ledger.unreadable_archives && (entries.length > 0 || !!ledger.observed_from && ledger.other_entries === 0)
  const daily = addonLedger(c, now)
  // A helper can match old rows and drop every newer one. Then the addon has a day that the save should also have.
  const last = Math.floor((entries.at(-1)?.t ?? 0) / DAY)
  const saved = Date.parse(saved_at?.ledger) / 1000
  const missed = daily?.days.some(d => d.day > last && (!entries.length || (d.day + 1) * DAY <= saved))
  if (helper && !missed) return {source: 'helper', entries, days: null, daily}
  if (daily && (daily.days.length || daily.recorded || daily.whole)) return {source: 'addon', entries: [], days: daily.days, daily}
  return {source: null, entries, days: null, daily}
}

// Compare the same recorded UTC days as income, including days with only
// non-auction activity. Never infer receipts from the sign of a daily net.
export function auctionCashFlow(ctx, c, now, total, zh) {
  const {source, days, daily, entries} = ledgerView({ctx, c, now})
  if (!source) return {netCopper: null, why: (zh ? '没有可核对的拍卖现金流。请启用 Journalator 并重新记录。' :
    'Auction cash flow is unknown. Enable Journalator and record activity on this character.') + steps('enable:Journalator', 'ledger')}
  const byDay = new Map()
  for (const {day, kinds} of days ?? []) byDay.set(day, (kinds.Invoices ?? 0) + (kinds.Posting ?? 0))
  for (const {t, kind, gold_copper} of entries) {
    const day = Math.floor(t / DAY)
    const amount = kind === 'Invoices' || kind === 'Posting' ? gold_copper : 0
    byDay.set(day, (byDay.get(day) ?? 0) + amount)
  }
  const values = [...byDay.values()]
  const above = threshold => values.filter(n => n > threshold).length
  return {src: days ? 'Journalator/ledgerDays' : 'Journalator/ledger',
    as_of: days ? new Date(daily.at * 1000).toISOString() : ctx.saved_at?.ledger ?? null,
    recordedDays: values.length, netCopper: values.reduce((sum, n) => sum + n, 0),
    daysAboveBatch: total == null ? null : above(total), daysAbove30Gold: above(300000),
    ...(days && daily.unread ? {unreadEntries: daily.unread} : {}),
    ...(total == null ? {why: zh ? '没有已核算的每日批次收益可比较。' : 'No daily batch estimate to compare.'} : {}),
    say: zh ? '近30天有记录的UTC日，Invoices 加 Posting 是拍卖现金流，不是利润。发票已扣购买支出，包括自用物品，材料可能在另一天付款。不能外推高收入日。' :
      'Auction cash flow, not profit. Invoices plus Posting on recorded UTC days in the last 30 days. Invoices net out purchases, including own use. Materials may be paid for on another day. Never extrapolate a good day.'}
}
