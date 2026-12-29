import {knownInstance, place} from './recap-places.mjs'

// GetInstanceInfo also returns a continent outdoors. Only collapse a known
// outdoor place or a known non-drop without an instance. Keep uncertain items.
const world = new Set(['Eastern Kingdoms', 'Kalimdor', '东部王国', '卡利姆多',
  'Stormwind City', 'Stormwind', 'Ironforge', 'Darnassus', 'Orgrimmar', 'Thunder Bluff', 'Undercity',
  '暴风城', '铁炉堡', '达纳苏斯', '奥格瑞玛', '雷霆崖', '幽暗城'])
export const outdoor = name => world.has(name)

// The thin farm projection discards origin. Reliable history retains the
// original event under recent. An older unmarked receipt is not proof of loot.
export const dropEvent = e => e.kind === 'loot' && (e.recent ?? e).data?.origin === 'loot' &&
  Number.isSafeInteger(e.data?.count) && e.data.count > 0
const receipt = data => data.origin && data.origin !== 'loot'

export function dungeonEvents(rows, entries, zh) {
  const kept = []
  let other = 0, last = 0
  for (const e of rows) {
    const {data, kind} = e, time = e.eventTime || e.observedAt
    const instance = data.instance
    const inside = knownInstance(place(instance))
    const elsewhere = outdoor(instance) || kind === 'loot' && !instance && receipt(data)
    // A contradictory map inside a tracker window cannot safely rule out a drop.
    const conflict = elsewhere && entries?.some(r => r.enter <= time && time < r.leave)
    if (elsewhere && !conflict) {
      other++
      last = Math.max(last, time)
      continue
    }
    kept.push({e, kind: kind === 'loot' && receipt(data) ? 'itemReceived' : kind,
      ...(!inside ? {placeStatus: 'unknown'} : {})})
  }
  return {kept, ...(other ? {otherEvents: {count: other, src: 'ForeverLink/events', as_of: new Date(last * 1000).toISOString(),
    note: zh ? '这些记录发生在副本外，或属于未注明地点的非掉落物品。' :
      'Events outside instances or non-drop receipts without a place.'}} : {})}
}
