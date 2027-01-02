// Only look up individual public IDs already needed by this response.
// Do not send user-entered text, characters, stock, prices or quest progress.
import {validAuctionItem} from './public-auctions.mjs'
import {WUXIAN_ORIGIN, WUXIAN_SOURCE} from './wuxian-client.mjs'

// Retain the reservation across the local rerender, including pending and
// failed fetches. Never infer remaining CN requests from the displayed fields.
export const factMarketLimits = new WeakMap()

export function factRequest(name, args, out) {
  const ids = new Set()
  const add = (kind, id) => {
    if (validAuctionItem(id) && ids.size < 4) ids.add(kind + ':' + id)
  }
  if (name === 'quest_chain' && !['not_in_forever', 'not_open_in_forever', 'replaced_in_forever'].includes(out.status)) {
    add('quest', out.target?.quest ?? Number(args.quest))
    for (const row of out.next ?? []) add('quest', row.quest)
    for (const row of out.activeQuests ?? []) add('quest', row.quest)
  }
  if (name === 'reputation_plan') {
    for (const group of out.factions ?? []) for (const row of group.quests ?? []) {
      if (row.requirements?.length) add('quest', row.quest)
    }
  }
  if (name === 'next_steps') for (const group of out.groups ?? []) for (const row of group.steps ?? []) {
    if (row.kind === 'gear') add('item', row.value?.item?.item)
    if (row.kind === 'reputation') add('quest', row.quest)
  }
  if (name === 'gear_upgrades' || name === 'upgrade_per_gold') {
    for (const slot of out.slots ?? []) for (const row of slot.upgrades ?? []) {
      if (!row.owned || row.origin === 'classic-addon-data') add('item', row.item)
    }
    for (const row of [...(out.upgrades ?? []), ...(out.preRaid?.pieces ?? []), ...(out.preRaid?.farmInstead ?? [])]) add('item', row.item)
    for (const slot of out.slots ?? []) for (const row of slot.current ?? []) {
      if (out.enchants && !slot.upgrades?.length) continue
      if (!row.itemLevelSource && row.itemLevel && row.origin === 'classic-addon-data') add('item', row.item)
    }
  }
  if (name === 'vendor_flips') for (const row of [...(out.buyAndVendor?.items ?? []), ...(out.buyAtNeutralAndVendor?.items ?? [])]) {
    if (!row.vendorSource) add('item', row.item)
  }
  if (['inventory_lookup','price','price_history'].includes(name) &&
      (out.kind === 'gear' || out.deposits?.faction?.estimatedCopper != null || /unverified/.test(out.nameSource ?? out.nameEvidence?.nameSource))) {
    add('item', out.item ?? Number(args.item))
  }
  return [...ids]
}

const positive = value => /^\d{1,6}$/.test(value) && Number(value) > 0 ? Number(value) : undefined
const text = (value, max = 300) => value && value.length <= max && !/[<>\r\n]|临时|Questie|Spyglass/i.test(value) ? value : undefined
const sourceKinds = {专业制造: 'crafted', 专业制作: 'crafted', 任务奖励: 'quest', 商人出售: 'vendor', 世界掉落: 'world', 首领掉落: 'drop'}

// Never treat provisional maps, drop lists, vendors or third-party chain
// relations on a Wuxian page as client data. Parse only known fields.
export function parseClientFact(key, doc) {
  if (typeof doc !== 'string') return null
  const [kind, id] = key.split(':')
  const table = doc.split(/^## /m, 1)[0]
  const fields = new Map([...table.matchAll(/^\| ([^|\n]+) \| ([^|\r\n]+) \|\r?$/gm)].map(([,k,v]) => [k,v]))
  const build = doc.match(/国服客户端 (\d+\.\d+\.\d+\.\d+)/)?.[1]
  const name = text(doc.match(/^# (.+)/)?.[1], 120)
  if (!build || !name || fields.get(kind === 'item' ? '物品 ID' : '任务 ID') !== id) return null
  const source = {name: WUXIAN_SOURCE, url: WUXIAN_ORIGIN + '/' + kind + '/' + id, clientBuild: build}
  if (kind === 'item') {
    const money = /^(?:(\d+)金\s*)?(?:(\d+)银\s*)?(?:(\d+)铜)?$/.exec(fields.get('售价'))
    const sell = money && Number(money[1] ?? 0) * 10000 + Number(money[2] ?? 0) * 100 + Number(money[3] ?? 0)
    const sourceKind = sourceKinds[fields.get('来源类型')]
    return {item: Number(id), name, source, itemLevel: positive(fields.get('装等')),
      requiredLevel: positive(fields.get('需要等级')), ...(Number.isSafeInteger(sell) ? {vendorSellCopper: sell} : {}),
      ...(typeof sourceKind === 'string' ? {sourceKind} : {}),
      ...(text(fields.get('属性')) ? {estimatedStats: fields.get('属性')} : {})}
  }
  const levels = /^(\d+)(?:（(\d+) 级可接）)?$/.exec(fields.get('等级'))
  const section = doc.split(/^## 需要\s*$/m)[1]?.split(/^## |^---/m,1)[0]
  const lines = section?.trim().split(/\r?\n/) ?? []
  const requirements = lines.map(line => {
    const match = /^- \[([^\]]+) ×(\d+)\]\(https:\/\/wuxianwow\.com\/item\/(\d+)\)$/.exec(line)
    if (!match || !text(match[1],120) || !validAuctionItem(Number(match[3])) || !positive(match[2])) return null
    return {item:Number(match[3]), nameZh:match[1], qty:Number(match[2])}
  })
  return {quest:Number(id), name, source, level:positive(levels?.[1]), minLevel:positive(levels?.[2]),
    objective:text(fields.get('目标')), ...(requirements.length && requirements.every(Boolean) ? {requirements} : {})}
}

export function withClientFacts(input, facts = []) {
  if (!facts.length) return input
  const foreverItems = {}, foreverQuests = {}
  for (const row of facts) {
    if (row.item) foreverItems[row.item] = row
    if (row.quest) foreverQuests[row.quest] = row
  }
  return {...input, db: {...input.db, foreverItems, foreverQuests},
    snapshot: input.snapshot && {...input.snapshot, foreverItems}}
}
