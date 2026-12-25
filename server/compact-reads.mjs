import {compareInstants, feedStatus, inventoryCapture, inventoryNames, inventoryStamp, latestItemQuote, loadedAddonVersion, mailboxCapture, nameSuggestionWhy, sectionFreshness} from './live-tools.mjs'
import {gearIdentity} from './gear-tools.mjs'
import {guildBankCount} from './guild-bank.mjs'
import {REFERENCE_NOTE} from './reference-prices.mjs'
import {statNeeds, unread} from './character-panels.mjs'
import {itemPlaces, LAYOUT_ADDON, placeText, readLayout} from './bag-layout.mjs'
import {newerAddon, readAgain, steps} from './player-steps.mjs'

const iso = t => Number.isFinite(t) && t > 0 && t < 1e11 ? new Date(t * 1000).toISOString() : null
const normalized = value => typeof value === 'string' ? value.trim().toLowerCase() : ''
const safeName = value => typeof value === 'string' ? Array.from(value.slice(0, 160)).slice(0, 80).join('') : null

export function statCaptures(current, saved, confirmedAt) {
  const live = current?.sections?.stats
  const unavailable = current?.unavailable?.stats
  const stored = saved?.readiness?.stats
  return [
    live && !(unavailable?.eventTime >= live.eventTime) && {data: live.data, src: (live.source || 'ForeverLink') + '/stats',
      as_of: iso(live.eventTime), freshness: sectionFreshness(current, 'stats', confirmedAt)},
    stored && {data: stored.data, src: 'Owner snapshot/ForeverLink/stats', as_of: iso(stored.eventTime)},
  ].filter(Boolean).sort((a, b) => compareInstants(b.as_of, a.as_of))
}

const scalar = value => typeof value === 'number' && Number.isFinite(value)
const readPath = (object, path) => path.split('.').reduce((value, key) =>
  value && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined, object)
const armoryKeys = {rangedAP: 'RANGED_ATTACK_POWER', meleeAP: 'ATTACK_POWER', healthMax: 'HEALTH', manaMax: 'MANA'}
const armoryStat = (stat, groups) => {
  if (stat.includes('.') && !stat.startsWith('attributes.') && !stat.startsWith('resistances.')) return null
  const key = Object.hasOwn(armoryKeys, stat) ? armoryKeys[stat] : stat.startsWith('resistances.')
    ? stat.split('.')[1].toUpperCase() + '_RESISTANCE' : stat.split('.').at(-1).replace(/[A-Z]/g, letter => '_' + letter).toUpperCase()
  // The live page writes ATTACKPOWER and CRITICALSTRIKE; older shapes used ATTACK_POWER.
  const plain = value => value.toUpperCase().replaceAll('_', '')
  const rows = (groups ?? []).flatMap(group => group.stats)
    .filter(row => typeof row?.enum === 'string' && plain(row.enum) === plain(key))
  if (rows.length !== 1) return null
  const {value} = rows[0]
  return scalar(value) ? value : typeof value === 'string' && /^-?\d+(?:\.\d+)?%$/.test(value) ? Number.parseFloat(value) : null
}

export function selectedStat(stat, current, saved, snapshot, armory, confirmedAt) {
  const selection = {stat, ...(/^(?:rangedCrit|meleeCrit|hitModifier|rangedHitModifier|itemHitPercent|dodge|parry|block|spellCrit|(?:hit|haste|expertise)\.\w+|ratingBonus\.(?:melee|ranged|spell)(?:Hit|Crit|Haste))$/.test(stat)
    ? {unit: 'percent'} : {})}
  const captures = statCaptures(current, saved, confirmedAt)
  if (saved?.stats) captures.push({data: saved.stats, src: saved.stats.src || saved.stats.source || 'Owner snapshot/stats',
    as_of: saved.stats.as_of ?? snapshot?.savedUTC?.[saved.id.split('-')[0] + '-BagBrother'] ?? null})
  for (const {data, src, as_of, freshness} of captures) {
    const value = readPath(data, stat)
    if (scalar(value)) return {status: 'known', ...selection, value, src, as_of, ...freshness}
  }
  if (armory?.status === 'known') {
    const value = armoryStat(stat, armory.data.stats)
    if (value !== null) return {status: 'known', ...selection, value, src: 'armory', as_of: armory.as_of ?? null,
      note: 'Armory values update after logout.'}
  }
  return {status: 'unknown', ...selection, value: null, src: captures[0]?.src ?? null, as_of: captures[0]?.as_of ?? null,
    why: 'No observation of this stat.', ...(statNeeds(current, stat) ? {needs: statNeeds(current, stat)} : {})}
}

// Where each listed item is. The slots have a clock of their own, so an item whose total differs gets no place.
export function itemSlots(kind, liveChar, held) {
  const key = kind === 'bank' ? 'bankLayout' : 'bagLayout', section = liveChar?.sections?.[key]
  const rows = readLayout(section?.data?.slots)
  if (!rows) {
    const version = loadedAddonVersion(liveChar)
    const old = !version || version.localeCompare(LAYOUT_ADDON, 'en', {numeric: true}) < 0
    return {places: liveChar?.unavailable?.[key] ? {status: 'unknown', why: 'The addon found more here than it can send.'}
      : unread(old ? newerAddon(version, LAYOUT_ADDON) + (kind === 'bank' ? steps('bank') : '')
        : kind === 'bank' ? 'one visit to the bank' + steps('bank') : 'the first read, within a minute of login, outside combat' + readAgain(liveChar))}
  }
  const found = itemPlaces(kind, rows)
  const moved = [...held].some(([id, count]) => found.get(id)?.count !== count) || [...found.keys()].some(id => !held.has(id))
  return {of: id => found.get(id)?.count === held.get(id) ? {where: placeText(found.get(id))} : {},
    places: {status: moved ? 'partial' : 'known', src: (section.source || 'ForeverLink') + '/' + key, as_of: iso(section.eventTime),
      note: (moved ? 'An item without where changed after its slot was read. ' : '') + (kind === 'bank' ? 'As the bank was when last read.'
        : 'The addon sends slots at most every 5 minutes, so a newer move can be missing.')}}
}

export function inventoryLookup(snapshot, live, args, now, db, reference) {
  const char = snapshot?.characters?.find(row => row.id === args.id)
  const current = live?.characters?.[args.id]
  const term = normalized(String(args.item))
  const catalog = inventoryNames(snapshot, char, current, db, args.lang)
  const name = id => safeName(catalog.name(id))
  let item = /^\d+$/.test(term) ? Number(term) : null
  if (item === null) {
    const matches = catalog.matches(term)
    if (matches.size !== 1) return matches.size
      ? {status: 'ambiguous', candidates: [...matches].sort((a, b) => a - b).map(item => ({item, name: name(item), ...catalog.provenance(item)})),
        why: 'Pass one of the item IDs.'}
      : (suggestions => ({status: 'unknown', item: null, ...(suggestions.length ? {suggestions} : {}),
        why: suggestions.length ? nameSuggestionWhy(suggestions) : 'No item matched that exact name. Try its item ID.'}))(catalog.suggestions(term))
    item = [...matches][0]
  }

  const {confirmedAt} = feedStatus(live, current, now)
  const captureBags = inventoryCapture(snapshot, char, current, 'bags', now, confirmedAt)
  const captureBank = inventoryCapture(snapshot, char, current, 'bank', now)
  const captureMail = mailboxCapture(current, now)
  const location = (capture, why) => {
    const count = capture?.counts.get(item) ?? (capture && !capture.partial ? 0 : null)
    return {count, ...inventoryStamp(capture), ...(count === null ? {why} : {})}
  }
  const bags = location(captureBags, 'Not read yet. The addon reads bags at login, outside combat.' + readAgain(current)), bank = location(captureBank, 'Not read yet. It needs one visit to the bank.' + steps('bank')),
    mail = location(captureMail, 'Not read yet. It needs one visit to a mailbox.' + steps('mailbox'))
  if (bags.explain && bags.confirmedAt && bags.lastChangedAt) bags.explain = 'Unchanged through confirmedAt.'
  if (captureMail?.notRead) mail.unreadLetters = captureMail.notRead
  if (captureMail?.uncertain) mail.note = 'Reopen mailbox to verify stock.' + steps('mailbox')
  const cod = captureMail?.items.get(item)?.cod
  if (cod) mail.codExcluded = cod
  // Which slot, for a location that holds the item. What is missing is said once, not for each location.
  let places
  for (const [kind, row, capture] of [['bags', bags, captureBags], ['bank', bank, captureBank]]) {
    if (!(row.count > 0)) continue
    const slots = itemSlots(kind, current, capture.counts), where = slots.of?.(item).where
    if (where) Object.assign(row, {where, whereAsOf: slots.places.as_of})
    else places ??= slots.of ? {why: 'The count changed after its slot was read.'}
      // Without a reported addon version the slot is only an extra to a known count.
      : !loadedAddonVersion(current) ? {why: `ForeverLink addon ${LAYOUT_ADDON} and later record which slot holds it.`}
      : slots.places.needs ? {needs: slots.places.needs} : {why: slots.places.why}
  }
  const owned = [bags.count, bank.count, mail.count].filter(count => count !== null)
  const observedTotal = owned.length ? owned.reduce((total, count) => total + count, 0) : null
  const guildbank = guildBankCount(current?.sections?.guildbank, item, now)
  const own = latestItemQuote(current, char, snapshot, live?.priceHistory?.[args.id], item, now)
  const ref = own?.as_of ? null : reference?.full(item)
  const quote = ref?.marketValue > 0 ? {copper: ref.marketValue, kind: 'reference', region: ref.region,
    src: ref.source, as_of: ref.as_of, scope: ref.scope, stale: ref.stale ?? false, note: REFERENCE_NOTE, credit: ref.credit, link: ref.link}
    : own ?? {copper: null, src: null, as_of: null}
  const status = !owned.length ? 'unknown' : owned.length < 3 || captureMail?.uncertain || captureBank?.partial ? 'partial' : 'known'
  return {status, item, ...catalog.provenance(item), name: name(item) ?? (!/^\d+$/.test(term) ? safeName(args.item) : null),
    ...gearIdentity(snapshot, char, current, db, item), observedTotal, bags, bank, mail, ...(places ? {places} : {}), ...(guildbank ? {guildbank} : {}), quote}
}
