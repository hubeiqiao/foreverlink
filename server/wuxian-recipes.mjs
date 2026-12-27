import {parseClientFact} from './forever-facts.mjs'
import {enchantSlot, orderEnchantOptions, singleStat, thriftyOrder} from './enchant-effects.mjs'
import {AUCTION_DAY, AUCTION_HOUR, validAuctionItem} from './public-auctions.mjs'
import {WUXIAN_ORIGIN, WUXIAN_SOURCE, readWuxian, readWuxianTool, reserveWuxianRequest, wuxianBlock, wuxianDay} from './wuxian-client.mjs'

export const RECIPE_TTL = 30 * AUCTION_DAY
const prefix = 'recipe-cache:'
const retryDelay = 15 * 60_000
const foregroundMs = 2000
const profession = '附魔'
const enchantSkill = 333
const ranks = /^(?:劣质|初级|次级|强效|超强|极效|特效|卓越)/
const spaces = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/[‐‑–—]/g, '-')
const key = value => spaces(value).replace(/[\s-]/g, '')
const canonical = value => key(value).replace(/^附魔胸甲状态$/, '附魔胸甲属性')
const slots = {neck: '项链', necklace: '项链', cloak: '披风', chest: '胸甲', bracer: '护腕', bracers: '护腕', gloves: '手套',
  boots: '靴子', shield: '盾牌', weapon: '武器', '2h weapon': '双手武器', 'two-handed weapon': '双手武器', ring: '戒指'}
const chineseSlots = [...new Set(Object.values(slots))].sort((a, b) => b.length - a.length)
const stats = {agility: '敏捷', stats: '属性', 'all stats': '属性', 'all attributes': '属性',
  strength: '力量', stamina: '耐力', intellect: '智力', spirit: '精神', health: '生命',
  mana: '法力', defense: '防御', protection: '防护', resistance: '抗性', 'fire resistance': '火焰抗性',
  'shadow resistance': '暗影抗性', 'frost resistance': '冰霜抗性', speed: '速度'}
const rankNames = {minor: '初级', lesser: '次级', greater: '强效', superior: '超强', major: '极效'}
const slotPattern = Object.keys(slots).sort((a, b) => b.length - a.length).join('|')
const englishEnchant = new RegExp('^(?:enchant )?(' + slotPattern + ')(?:\\s*-\\s*|\\s+)(.+)$')
const knownRecipes = new Map([[13419, 'Enchant Cloak - Minor Agility'], [13882, 'Enchant Cloak - Lesser Agility'],
  [13941, 'Enchant Chest - Stats'], [1219587, 'Enchant Cloak - Agility'], [1249059, 'Enchant Necklace - Agility']])
export const knownRecipeName = spell => knownRecipes.get(spell)
const disputed = 7376 // A captured tooltip conflicts with the client record for this rank.

const remoteId = (value, kind) => {
  const match = new RegExp('^' + kind + ':(\\d{1,9})$').exec(value)
  return match && validAuctionItem(Number(match[1])) ? Number(match[1]) : null
}
const itemLink = /\[([^\]\r\n]+)\]\(https:\/\/wuxianwow\.com\/item\/(\d{1,9})\)/
const cleanText = (value, max = 300) =>
  typeof value === 'string' && value.trim() && value.length <= max && !/[<>\r\n]/.test(value) ? value.trim() : null
const tableField = (doc, field) => doc.match(new RegExp('^\\| ' + field + ' \\| ([^|\\r\\n]+) \\|\\r?$', 'm'))?.[1]
const heading = (doc, name) => {
  const header = new RegExp('^## ' + name + '[ \t]*\\r?\\n', 'm').exec(doc)
  return header && doc.slice(header.index + header[0].length).split(/^## |^---/m, 1)[0]
}

// The item page links both the recipe and the scroll tooltip. The recipe is authoritative for materials.
function parseItemPage(doc, id) {
  if (Number(tableField(doc, '物品 ID')) !== id) throw Error('Unrecognized Wuxian item page')
  const section = heading(doc, '教授配方[^\\n]*') ?? heading(doc, '由以下配方制作')
  const recipe = Number(section?.match(/\]\(https:\/\/wuxianwow\.com\/recipe\/(\d{1,9})\)/)?.[1])
  return {recipe: validAuctionItem(recipe) ? recipe : null, name: cleanText(doc.match(/^# (.+)/)?.[1], 120)}
}

function parseRecipePage(doc, id) {
  const name = cleanText(doc.match(/^# (.+)/)?.[1], 120)
  const spell = Number(tableField(doc, '法术 ID'))
  const skill = tableField(doc, '专业')?.match(/^\[([^\]]+)\]\(https:\/\/wuxianwow\.com\/profession\/(\d+)\)$/)
  const build = doc.match(/国服客户端 (\d+\.\d+\.\d+\.\d+)/)?.[1]
  if (Number(tableField(doc, '配方 ID')) !== id || !validAuctionItem(spell) || !name || !skill || !build) {
    throw Error('Unrecognized Wuxian recipe page')
  }
  const lines = heading(doc, '材料')?.split(/\r?\n/).filter(line => line.trim()) ?? []
  const reagents = lines.map(line => {
    const match = line.match(new RegExp('^- ' + itemLink.source + ' · ×(\\d{1,6})$'))
    if (!match || !cleanText(match[1], 120) || !validAuctionItem(Number(match[2])) || Number(match[3]) < 1) {
      throw Error('Unreadable Wuxian reagent')
    }
    return {item: Number(match[2]), name: match[1], qty: Number(match[3])}
  })
  if (reagents.length > 12) return null
  const product = heading(doc, '产出')?.match(new RegExp(itemLink.source + '(?: · ×(\\d{1,4}))?'))
  const teachers = heading(doc, '教授此配方的物品') ?? ''
  const scrolls = [...teachers.matchAll(new RegExp(itemLink.source, 'g'))]
  const scroll = Number(skill[2]) === enchantSkill ? scrolls.find(row => row[1].startsWith('附魔') && canonical(row[1]) === canonical(name)) : null
  const teaching = scrolls.find(row => /^(?:结构图|公式)[：:]/.test(row[1]) &&
    cleanText(row[1], 120) && validAuctionItem(Number(row[2])))
  // Only retain client-proven acquisition notes on the teaching item itself.
  // Third-party drop tables on item pages are outside this source.
  const note = teaching && teachers.slice(teaching.index + teaching[0].length).split(/\r?\n/, 1)[0]
  const acquisition = note && cleanText(note.split('·').find(part => /声望|^\s*来源[：:]/.test(part) && !/临时|Spyglass/i.test(part)))
  const schematic = teaching && {item: Number(teaching[2]), name: teaching[1], url: WUXIAN_ORIGIN + '/item/' + teaching[2],
    ...(acquisition ? {acquisition} : {})}
  const skillRange = tableField(doc, '技能区间') ?? ''
  const skillAt = color => Number(skillRange.match(new RegExp('(\\d+) 变' + color))?.[1]) || null
  if ([product, scroll].some(row => row && (!validAuctionItem(Number(row[2])) || !cleanText(row[1], 120)))) return null
  const effectText = cleanText(tableField(doc, '效果'))
  return {recipeId: id, spell, name, ...(knownRecipes.has(spell) ? {nameEn: knownRecipes.get(spell)} : {}),
    profession: skill[1], skillLine: Number(skill[2]), effectText, reagents, ...(schematic ? {schematic} : {}),
    skillLevels: {learn: Number(tableField(doc, '学习需求（橙）')) || null, yellow: skillAt('黄'), green: skillAt('绿'), grey: skillAt('灰')},
    product: product ? {item: Number(product[2]), name: product[1], qty: Number(product[3]) || 1}
      : scroll ? {item: Number(scroll[2]), name: scroll[1], kind: 'enchant_scroll'} : null,
    source: {name: WUXIAN_SOURCE, url: WUXIAN_ORIGIN + '/recipe/' + id, clientBuild: build},
    forever_verified: true}
}

function observedEffect(row) {
  if (row.recipeId !== disputed) return row
  return {...row, effectText: '敏捷+1（游戏内记录，当前效果需核对）', effectVerified: false,
    ...(row.effectText ? {providerEffectText: row.effectText} : {}),
    effectNote: 'An in-game record showed +1 Agility for this rank. Check the current in-game tooltip before buying.'}
}

function enchantIntent(value) {
  const text = spaces(value)
  const english = englishEnchant.exec(text)
  if (english) {
    const rank = /^(minor|lesser|greater|superior|major) (.+)$/.exec(english[2])
    const stat = stats[rank?.[2] ?? english[2]]
    if (stat) return {query: '附魔' + slots[english[1]] + (rankNames[rank?.[1]] ?? '') + stat}
  }
  const query = text.replace(/全属性|所有属性/g, '属性')
  // For effect requests, require a specific slot, stat and explicit number.
  const slot = chineseSlots.find(slot => query.includes(slot))
  const stat = Object.values(stats).sort((a, b) => b.length - a.length).find(stat => query.includes(stat))
  const amount = query.match(/\+\s*(\d{1,3})/)
  if (slot && stat && amount) return {query: '附魔' + slot + stat, amount: Number(amount[1])}
  if (text.startsWith('附魔')) return {query: text}
  if (slot && stat && key(text).startsWith(slot)) return {query: '附魔' + text}
  return null
}

export const isEnchantQuery = value => Boolean(enchantIntent(value) || /^(?:enchant\s|item:273\d|附魔)|瞄准镜$/.test(spaces(value)))

// Compare one slot and one stat family, with the rank kept separately for exact name selection.
function family(value) {
  const name = canonical(value)
  const slot = chineseSlots.find(slot => name.startsWith('附魔' + slot))
  return slot ? slot + ':' + name.slice(2 + slot.length).replace(ranks, '') : null
}
const candidate = row => ({recipeId: row.recipeId, name: row.name,
  ...(row.nameEn ? {nameEn: row.nameEn} : {}), effectText: row.effectText ?? null,
  ...(row.effectVerified === false ? {effectVerified: false, providerEffectText: row.providerEffectText, effectNote: row.effectNote} : {}),
  source: row.source})

// The default route uses a particular CN house. Keep only public ranking
// hints, how a recipe is learned and what one craft takes, never the guide's prices or craft estimates.
const guideColors = new Map([['橙色','orange'], ['黄色','yellow'], ['绿色','green'], ['灰色','grey']])
function parseGuide(data, profession) {
  if (data?.outcome !== 'ok' || data.name !== profession || !validAuctionItem(data.id) || !Array.isArray(data.plan)) return null
  const bands = []
  for (const row of data.plan.slice(0, 300)) {
    const bounds = /^(\d{1,3})\s*[-–—]\s*(\d{1,3})$/.exec(row?.band)
    if (!bounds || !validAuctionItem(row.recipe_id)) continue
    const from = Number(bounds[1]), to = Number(bounds[2])
    if (from >= to || to > 300) continue
    const materials = Array.isArray(row.materials_per_craft)
      ? row.materials_per_craft.slice(0, 12).map(m => m?.item_id).filter(validAuctionItem) : []
    const learn = cleanText(row.learn, 60)
    // One unreadable count makes the whole list unusable.
    const reagents = (row.materials_per_craft ?? []).map(m => ({item: m?.item_id, name: cleanText(m?.name, 120), qty: m?.count}))
    const complete = reagents.length > 0 && reagents.length <= 12 && reagents.every(m => validAuctionItem(m.item) && Number.isSafeInteger(m.qty) && m.qty > 0)
    bands.push({from, to, recipeId: row.recipe_id, name: cleanText(row.name, 120), materials,
      color: guideColors.get(row.colour) ?? null, ...(learn ? {learn} : {}), ...(complete ? {reagents} : {})})
  }
  return {skillLine: data.id, url: WUXIAN_ORIGIN + '/profession/' + data.id, bands}
}

function rangeRecord(page) {
  const {recipeId, spell, skillLine, profession, skillLevels, source} = page
  return {recipeId, spell, skillLine, profession, skillLevels, source, item: page.product?.item}
}

function indexRow(row) {
  const recipeId = remoteId(row?.id, 'recipe')
  const name = cleanText(row?.title, 120)
  return recipeId && name ? {recipeId, name, effectText: cleanText(row.effect) ?? cleanText(row.snippet),
    ...(cleanText(row.profession, 60) ? {profession: row.profession} : {})} : null
}
const queryIsPublicName = query => /^[\p{L}\p{N} +.'’:\-()]{2,120}$/u.test(query)
const professionMatches = (text, row) => !text ||
  spaces(row.profession).includes(spaces(text)) ||
  (row.profession === profession && 'enchanting'.includes(spaces(text)))
const matchesEffect = (row, amount) => row.recipeId !== disputed &&
  new RegExp('\\+\\s*' + amount + '(?!\\d)').test(row.effectText ?? '')

export class WuxianRecipeCache {
  #pending = new Map()

  constructor(kv, fetchImpl, clock = Date.now) {
    const memory = new Map()
    this.kv = kv ?? {get: name => memory.get(name), put: (name, value) => memory.set(name, value),
      delete: name => memory.delete(name), list: () => memory}
    this.fetch = fetchImpl
    this.clock = clock
  }

  async #cached(name, permit, read, ttl = RECIPE_TTL) {
    const now = this.clock(), storage = prefix + name
    const cached = this.kv.get(storage)
    if (cached?.expires > now) return cached.value
    if (this.#pending.has(storage)) return this.#pending.get(storage)
    if (!reserveWuxianRequest(this.kv, now, permit, name.startsWith('guide:') ? 0 : undefined)) throw Error('Wuxian request budget unavailable')
    const request = (async () => {
      try {
        const value = await read()
        this.kv.put(storage, {expires: now + (value === null ? Math.min(6 * AUCTION_HOUR, ttl) : ttl), value})
        return value
      } catch (error) {
        if (error?.status === 404) {
          this.kv.put(storage, {expires: now + 6 * AUCTION_HOUR, value: null})
          return null
        }
        const retryAt = this.clock() + retryDelay
        if (error?.status === 429) this.kv.put('retryAt', retryAt)
        this.kv.put(storage, {expires: retryAt, value: null})
        throw error
      }
    })()
    this.#pending.set(storage, request)
    try { return await request } finally { this.#pending.delete(storage) }
  }

  #prune() {
    const now = this.clock(), day = wuxianDay(now)
    if (this.kv.get(prefix + 'pruned') === day) return
    for (const [name, row] of this.kv.list({prefix})) if (name.startsWith(prefix) && row?.expires <= now) this.kv.delete(name)
    this.kv.put(prefix + 'pruned', day)
  }

  #page(kind, id, permit, parse) {
    return this.#cached(kind + ':' + id, permit, async () => {
      const page = await readWuxian('/' + kind + '/' + id + '.md', {headers: {Accept: 'text/markdown'}}, this.fetch)
      return parse(page.text, id)
    })
  }

  async #index(permit) {
    const rows = new Map()
    for (let offset = 0; offset < 500; offset += 100) {
      const page = await this.#cached('enchanting:' + offset, permit, async () => {
        const data = await readWuxianTool('recipes', {profession, limit: 100, offset}, this.fetch)
        if (data?.outcome !== 'ok' || !Array.isArray(data.results) || typeof data.has_more !== 'boolean') {
          throw Error('Unrecognized Wuxian enchanting catalog')
        }
        return {rows: data.results.map(indexRow).filter(Boolean), more: data.has_more}
      })
      if (!page) throw Error('Wuxian enchanting catalog is temporarily unavailable')
      for (const row of page.rows) rows.set(row.recipeId, row)
      if (!page.more) return [...rows.values()]
    }
    throw Error('Wuxian enchanting catalog is incomplete')
  }

  #search(query, permit) {
    return this.#cached('search:' + query, permit, async () => {
      const data = await readWuxianTool('search', {query, kind: 'recipe', limit: 20}, this.fetch)
      if (!['ok', 'empty'].includes(data?.outcome) || !Array.isArray(data.results)) throw Error('Unrecognized Wuxian search')
      const rows = data.results.map(indexRow).filter(Boolean)
      return rows.length ? rows : null
    })
  }

  // Use one permit across both indexes and all detail pages. Only public slot
  // categories and a sort preference reach the shared cache, never a loadout.
  async #equipment({enchantSlots, primary, thrifty, cn, factIds = []}) {
    this.#prune()
    // Leave at least three reservations for CN house discovery and price lookups.
    const auctionReserve = cn ? 3 : 0
    const permit = {remaining: 10 - auctionReserve}
    const facts = this.#facts(factIds.slice(0,2), permit)
    const keys = [...new Set(enchantSlots)]
    const [enchants, scopes] = await Promise.all([
      keys.some(key => key !== 'ranged') ? this.#index(permit).catch(() => null) : [],
      keys.includes('ranged') ? this.#search('瞄准镜', permit).catch(() => null) : [],
    ])
    const groups = new Map()
    for (const row of [...(enchants ?? []), ...(scopes ?? [])]) {
      const slot = enchantSlot(row.name, row.profession === '工程学' ? 202 : 333)
      if (!slot || !keys.includes(slot) || row.recipeId === disputed) continue
      if (!groups.has(slot)) groups.set(slot, [])
      groups.get(slot).push({...row, effect: singleStat(row.effectText)})
    }
    // Interleave slots so a large profession cannot consume the whole budget.
    const lists = keys.filter(key => groups.has(key))
      .map(key => orderEnchantOptions(groups.get(key), key === 'ranged' ? 'crit' : primary))
      .map(list => thrifty ? thriftyOrder(list) : list)
    const ids = []
    for (let i = 0; i < (lists.length > 1 ? 3 : 10); i++) {
      for (const list of lists) if (list[i]) ids.push(list[i].recipeId)
    }
    // Include the damage baseline for an existing Sniper Scope alongside the crit replacement.
    const sniper = groups.get('ranged')?.find(row => row.name === '狙击瞄准镜')
    if (sniper) ids.splice(2, 0, sniper.recipeId)
    const recipes = await Promise.all([...new Set(ids)].map(async id => {
      const page = await this.#page('recipe', id, permit, parseRecipePage).catch(() => null)
      if (!page || !keys.includes(enchantSlot(page.name, page.skillLine))) return null
      const fetched = this.kv.get(prefix + 'recipe:' + id)?.expires - RECIPE_TTL
      return {...page, as_of: Number.isFinite(fetched) ? new Date(fetched).toISOString() : null}
    }))
    const rows = recipes.filter(Boolean)
    return {recipes: rows, facts: await facts, partial: !enchants || !scopes || rows.length < lists.reduce((n, list) => n + list.length, 0),
      requestLimit: auctionReserve + permit.remaining}
  }

  async #facts(ids, permit = {remaining: 4}) {
    this.#prune()
    const selected = [...new Set(ids)].filter(id => /^(item|quest):[1-9]\d{0,8}$/.test(id)).slice(0,4)
    const rows = await Promise.all(selected.map(id => this.#cached('fact:' + id, permit, async () => {
      const doc = await readWuxianTool('fetch', {id, format: 'markdown'}, this.fetch)
      return parseClientFact(id, doc)
    }).catch(() => null)))
    return rows.filter(Boolean)
  }

  async #guide(profession) {
    this.#prune()
    const now = this.clock(), permit = {remaining: 1}
    const midnight = (wuxianDay(now) + 1) * AUCTION_DAY - 8 * AUCTION_HOUR
    const plan = await this.#cached('guide:' + profession, permit, async () => {
      const data = await readWuxianTool('profession_guide', {profession, section: 'plan'}, this.fetch)
      const guide = parseGuide(data, profession)
      return guide && {...guide, as_of: new Date(now).toISOString()}
    }, midnight - now).catch(() => null)
    // A warm page can identify a spell even if the two locales have
    // different names or materials. No upstream calls for this join.
    const pages = new Map()
    const guide = plan && {...plan, bands: plan.bands.map(band => {
      const id = band.recipeId
      if (!pages.has(id)) pages.set(id, this.kv.get(prefix + 'recipe:' + id))
      const hit = pages.get(id)
      const page = hit?.expires > now && hit.value
      return page?.skillLine === plan.skillLine && page.recipeId === id
        ? {...band, spell: page.spell, product: page.product?.item} : band
    })}
    return {guide, ...(guide ? {} : {guideBlock: wuxianBlock(this.kv, now)}), requestLimit: 9 + permit.remaining}
  }

  // Resolve route IDs through the ordinary recipe page cache before spending
  // the remaining permit on game spells. Never fetch a resolved spell twice.
  async #ranges({levelingSpells, levelingRecipes = [], cn, requestLimit = 10, detailLimit = 10}, progress) {
    this.#prune()
    const reserve = cn ? 3 : 0
    const permit = {remaining: Math.max(0, Math.min(10, requestLimit) - reserve)}
    const limit = Math.max(0, Math.min(detailLimit, permit.remaining))
    const recipes = [...new Set(levelingRecipes.filter(validAuctionItem))].slice(0, limit)
    const dated = (key, row) => {
      const fetched = this.kv.get(prefix + key)?.expires - RECIPE_TTL
      return {...row, as_of: Number.isFinite(fetched) ? new Date(fetched).toISOString() : null}
    }
    const pages = await Promise.all(recipes.map(async id => {
      const page = await this.#page('recipe', id, permit, parseRecipePage).catch(() => null)
      if (!page) return null
      const row = dated('recipe:' + id, rangeRecord(page))
      // A slow alternative must not hide the resolved current band when
      // the foreground deadline expires.
      progress.ranges = [...(progress.ranges ?? []), row]
      return row
    }))
    const route = pages.filter(Boolean)
    const known = new Set(route.map(row => row.spell))
    const ids = [...new Set(levelingSpells.filter(validAuctionItem))].filter(id => !known.has(id)).slice(0, limit - recipes.length)
    const ranges = await Promise.all(ids.map(async spell => {
      const key = 'spell:' + spell
      const row = await this.#cached(key, permit, async () => {
        const doc = await readWuxianTool('fetch', {id: key, format: 'markdown'}, this.fetch)
        const id = Number(tableField(doc, '配方 ID'))
        if (!validAuctionItem(id)) return null
        const page = parseRecipePage(doc, id)
        return page?.spell === spell ? rangeRecord(page) : null
      }).catch(() => null)
      return row && dated(key, row)
    }))
    return {ranges: [...route, ...ranges.filter(Boolean)], requestLimit: reserve + permit.remaining}
  }

  // The guide route of each profession, then its recipe pages in the guide's own order. The caller's rank decides
  // nothing here, so a request says only which profession was asked about.
  async #possible({possibleCrafts, cn}, progress) {
    this.#prune()
    const permit = {remaining: cn ? 7 : 10}
    const entries = progress.professions = possibleCrafts.slice(0, 2).map(() => ({recipes: []}))
    const routes = await Promise.all(entries.map(async (entry, i) => {
      const {guide, guideBlock, requestLimit} = await this.#guide(possibleCrafts[i])
      permit.remaining -= 10 - requestLimit
      Object.assign(entry, guide ? {guide} : {block: guideBlock})
      return [...new Set(guide?.bands.map(band => band.recipeId))]
    }))
    const reads = []
    for (let i = 0; i < Math.max(...routes.map(route => route.length)); i++) routes.forEach((route, n) => {
      if (route[i]) reads.push(this.#page('recipe', route[i], permit, parseRecipePage).then(page => {
        if (page?.skillLine !== entries[n].guide.skillLine) return
        const fetched = this.kv.get(prefix + 'recipe:' + route[i])?.expires - RECIPE_TTL
        entries[n].recipes.push({...page, as_of: Number.isFinite(fetched) ? new Date(fetched).toISOString() : null})
      }).catch(() => null))
    })
    await Promise.all(reads)
    return {professions: entries, requestLimit: permit.remaining + (cn ? 3 : 0)}
  }

  async resolve(request, waitUntil) {
    const progress = {pending: true}
    const pending = Array.isArray(request.possibleCrafts) ? this.#possible(request, progress)
      : request.levelingGuide ? this.#guide(request.levelingGuide)
      : Array.isArray(request.levelingSpells) ? this.#ranges(request, progress)
      : Array.isArray(request.enchantSlots) ? this.#equipment(request)
      : Array.isArray(request.factIds) ? this.#facts(request.factIds).then(facts => ({facts})) : this.#resolve(request)
    if (!waitUntil) return pending
    waitUntil(pending)
    let timer
    try {
      return await Promise.race([pending,
        new Promise(resolve => { timer = setTimeout(() => resolve({...progress}), foregroundMs) })])
    } finally { clearTimeout(timer) }
  }

  async #resolve({query, itemId, recipeId, profession: requestedProfession}) {
    const term = spaces(query)
    const intent = enchantIntent(term)
    if (!itemId && !recipeId && !queryIsPublicName(intent?.query ?? term)) return null
    const permit = {remaining: 10}
    this.#prune()
    try {
      if (validAuctionItem(itemId) && !recipeId) {
        const item = await this.#page('item', itemId, permit, parseItemPage)
        recipeId = item?.recipe
        if (!recipeId && !term) query = item?.name
      }
      const target = intent?.query ?? spaces(query)
      if (!recipeId && !queryIsPublicName(target)) return null
      const all = intent ? await this.#index(permit) : recipeId ? [] : await this.#search(target, permit) ?? []
      const exact = all.filter(row => canonical(row.name) === canonical(target))
      const familyKey = intent ? family(target) : null
      const related = group => group ? all.filter(row => family(row.name) === group && professionMatches(requestedProfession, row)) : []
      const siblings = related(familyKey)
      // The supplied name rank wins. An effect-only request never silently switches to a disputed or different rank.
      const matching = intent?.amount !== undefined
        ? siblings.filter(row => matchesEffect(row, intent.amount))
        : exact.length ? exact : all.filter(row => key(row.name).includes(key(target)))
      const filtered = matching.filter(row => professionMatches(requestedProfession, row))
      const detail = id => this.#page('recipe', id, permit, parseRecipePage)
      const describe = async row => {
        if (!row.effectText || row.recipeId === disputed) {
          const page = await detail(row.recipeId).catch(() => null)
          if (page) return candidate(observedEffect(page))
        }
        return candidate(observedEffect({...row, source: {name: WUXIAN_SOURCE, url: WUXIAN_ORIGIN + '/recipe/' + row.recipeId}}))
      }
      if (!recipeId && filtered.length !== 1) {
        const options = siblings.length ? siblings : filtered
        if (!options.length) return null
        return {candidates: await Promise.all(options.slice(0, 8).map(describe))}
      }
      const record = await detail(recipeId ?? filtered[0].recipeId)
      if (!record?.reagents.length || !professionMatches(requestedProfession, record)) return null
      if (itemId && record.product?.item !== itemId) return null
      if (intent?.amount !== undefined && !matchesEffect(record, intent.amount)) return null
      return {recipe: observedEffect(record), siblings: await Promise.all(related(family(record.name)).filter(row => row.recipeId !== record.recipeId)
        .slice(0, 8).map(describe))}
    } catch {
      return null
    }
  }
}
