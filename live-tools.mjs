// Read-only MCP tools over the live state uploaded by live.py (ForeverLink addon records).
// Every answer says how fresh it is and why data may be missing.

const AH_CUT = 0.05 // Auctionator's Constants.AfterAHCut = 0.95; not yet confirmed for Forever
const NEUTRAL_AH_CUT = 0.15 // goblin auction houses (Gadgetzan, Booty Bay, Everlook) in Classic
const STALE_PRICE_DAYS = 3
const HEARTBEAT_OK = 150 // live.py heartbeats every 60 s
const ADDON_OK = 330 // ForeverLink beats every 120 s while the game runs

const props = {
  id: {type: 'string', description: 'Character id from summary. Omit for the character currently or last played.'},
  lang: {type: 'string', enum: ['zh', 'en'], description: 'Name language. Default zh (official Chinese item, recipe, quest and profession names); pass en only when the user writes in English. Use the returned names as they are instead of translating them.'},
}
// Classic profession names in Chinese (zhCN client terms).
const PROF_ZH = {Alchemy: '炼金术', Blacksmithing: '锻造', Enchanting: '附魔', Engineering: '工程学', Herbalism: '草药学', Leatherworking: '制皮',
  Mining: '采矿', Skinning: '剥皮', Tailoring: '裁缝', Cooking: '烹饪', 'First Aid': '急救', Fishing: '钓鱼', Poisons: '毒药', Lockpicking: '开锁'}
const PROF_EN = Object.fromEntries(Object.entries(PROF_ZH).map(([en, cn]) => [cn, en]))
const zh = args => args.lang !== 'en'
// Live names follow the client locale (Chinese on this account); saved ones are English. Key by English, show in the asked language.
const canonProf = prof => PROF_EN[prof] || prof
const profName = (prof, args) => (zh(args) ? PROF_ZH[canonProf(prof)] : canonProf(prof)) || prof
function recipeNamer(snapChar, args) {
  const byEn = {}
  for (const p of Object.values(snapChar?.savedRecipes?.professions || {})) for (const r of p.recipes || []) if (r.nameZh) byEn[r.name] = r.nameZh
  return x => (zh(args) && (x.nameZh || byEn[x.name])) || x.name
}
const tool = (name, title, description, extra = {}) => ({
  name, title, description,
  inputSchema: {type: 'object', properties: {...props, ...extra}, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
})

export const liveTools = [
  tool('live_status', 'Live feed status',
    'Use first when live data looks missing or old. Says whether the game, the Mac companion and the in-game addon are reporting, and when each section was last updated.'),
  tool('quests', 'Current quest log',
    'Use when the player asks what quests they have, how much is left on one, or what can be turned in. Live quest log with objective counts; also gives the Questie completed-quest count.'),
  tool('professions', 'Professions and known recipes',
    'Use for profession skill levels and learned recipes with their reagents. Recipes come live from ForeverLink, or from DungeonsForeverProf saved data when the game is closed; each profession says its source and capture time.'),
  tool('dungeon_log', 'Dungeon and loot log',
    "Use for what just happened in a dungeon: boss encounters, the player's own loot, skill-ups, and current lockouts.",
    {sinceMinutes: {type: 'number', description: 'How far back to look, default 240.'}}),
  tool('reputation', 'Reputation',
    'Use when the player asks about reputation: standing with a faction, how far to the next level, or which factions are close. Names and standing labels are as the game client shows them.',
    {faction: {type: 'string', description: 'Part of a faction name. Omit for all.'}}),
  tool('talents', 'Talents',
    'Use when the player asks about their talent build (points per tree, talents and ranks, unspent points, the other spec with dual spec) or about Forever\'s legacy tree (传承树): available legacy points and, per node, rank, row and column, points needed in that tree, and the effect text the game shows. Names are as the game client shows them.'),
  tool('vendor_flips', 'Vendor flips',
    'Use when the player asks for risk-free gold: auction listings priced below what a vendor pays (buy and sell to a vendor), and known recipes where buying every reagent and selling the result to a vendor still makes money. Works from the auction scans the player already made (DungeonsForeverProf full scan, Auctionator); it never scans. Only the lowest listing per item is known, so the quantity at that price may be one.'),
  tool('craft_plan', 'Crafting plan and profit',
    'Use for which known recipes make money, what reagents to buy, whether to sell reagents or crafted items, and which crafts at least break even when sold to a vendor. Uses own bags, scanned auction prices with listing counts, vendor prices and bind-on-pickup flags; auction prices are last seen minimum listings, not sales.',
    {recipe: {type: 'string', description: 'Part of a recipe name, English or Chinese. Omit to rank all known recipes.'},
      profession: {type: 'string', description: 'Only this profession, English or Chinese (for example cooking or 烹饪).'},
      quantity: {type: 'number', description: 'How many crafts to plan, default 1.'},
      includeLocationBound: {type: 'boolean', description: 'Also use recipes that only work at one place (for example smelting Dark Iron at the Black Forge). Default false.'},
      sort: {type: 'string', enum: ['profit', 'own_mats', 'vendor', 'neutral'], description: 'profit (default): best profit buying every reagent; own_mats: crafts possible from bags, ranked by gain over selling those reagents; vendor: profit when selling the result to a vendor; neutral: profit buying reagents at the faction auction house and selling the result at the neutral one (Gadgetzan, Booty Bay, Everlook).'}}),
]
export const liveToolNames = new Set(liveTools.map(t => t.name))

const iso = t => (typeof t === 'number' && t > 0 ? new Date(t * 1000).toISOString() : null)
const age = (t, now) => (typeof t === 'number' && t > 0 ? Math.max(0, Math.round(now - t)) : null)

// Without a live current character, fall back to the saved character whose recipes were seen last, then the highest level.
export function defaultCharacter(live, snapshot) {
  if (live?.currentCharacter) return live.currentCharacter
  const seen = x => Math.max(0, ...Object.values(x.savedRecipes?.professions || {}).map(p => p.observedAt || 0))
  const best = [...(snapshot?.characters || [])].sort((a, b) => seen(b) - seen(a) || (b.level || 0) - (a.level || 0))[0]
  return best?.id || null
}

function pickCharacter(live, args, snapshot) {
  const id = args.id || defaultCharacter(live, snapshot)
  if (!id) return [null, null]
  return [id, live?.characters?.[id] || null]
}

// Live ForeverLink recipes per profession, else the newer DungeonsForeverProf capture from SavedVariables.
function recipeSets(c, snapChar) {
  const sets = {}
  for (const [prof, r] of Object.entries(c?.recipes || {})) sets[canonProf(prof)] = {...r, source: r.source || 'general.log'}
  for (const p of Object.values(snapChar?.savedRecipes?.professions || {})) {
    const cur = sets[p.name]
    if (cur && (cur.eventTime || 0) >= (p.observedAt || 0)) continue
    sets[p.name] = {eventTime: p.observedAt, source: 'savedvariables:DungeonsForeverProf',
      data: {count: p.learnedCount, recipes: p.recipes}}
  }
  return sets
}

// When the addon wrote it (log line time, else the addon's own clock). Not observedAt:
// a restarted companion re-reads old lines and would make a silent addon look live.
const written = r => r?.lineTime || r?.eventTime || 0
function lastAddonRecord(c) {
  let t = 0
  for (const s of Object.values(c?.sections || {})) t = Math.max(t, written(s))
  for (const r of Object.values(c?.recipes || {})) t = Math.max(t, written(r))
  for (const e of c?.events || []) if (String(e.source).startsWith('general.log')) t = Math.max(t, written(e))
  return t || null
}

export function feedStatus(live, c, now) {
  if (!live) return {status: 'no_live_data', explain: 'The Mac companion has never uploaded live data.'}
  const hb = live.heartbeat
  const hbAge = age(hb?.at, now)
  const addonAge = age(lastAddonRecord(c), now)
  let status, explain
  if (hbAge === null || hbAge > HEARTBEAT_OK) {
    status = 'companion_offline'
    explain = 'The Mac companion stopped reporting (Mac asleep, offline or not running). Data is from its last upload.'
  } else if (!hb.gameRunning) {
    status = 'game_closed'
    explain = 'The game is not running. Data is from the last play session.'
  } else if (addonAge === null || addonAge > ADDON_OK) {
    status = 'addon_silent'
    explain = 'The game is running but ForeverLink has not written recently (character select screen, addon disabled, or the log channel is not reaching disk).'
  } else {
    status = 'live'
    explain = 'Game, addon and companion are all reporting.'
  }
  return {status, explain, companionHeartbeatAgeSeconds: hbAge, addonLastRecordAgeSeconds: addonAge, uploadedAt: iso(live.updatedAt)}
}

function sectionMeta(sec, now) {
  if (!sec) return null
  return {eventTime: iso(sec.eventTime), ageSeconds: age(sec.eventTime, now), source: sec.source}
}

function missing(c, kind, hint) {
  const u = c?.unavailable?.[kind]
  return {status: 'unknown', reason: u ? `Addon reported: ${u.reason}` : hint}
}

function itemNames(c, snapChar, args = {}, questdb = null) {
  const names = {...(snapChar?.savedRecipes?.itemNames || {})}
  for (const p of c?.sections?.prices?.data?.prices || []) if (p.name) names[p.id] = p.name
  for (const e of c?.events || []) if (e.kind === 'loot' && e.data?.name) names[e.data.id] = e.data.name
  if (zh(args)) {
    for (const [i, e] of Object.entries(questdb?.items || {})) if (e.zn) names[i] = e.zn
    Object.assign(names, snapChar?.savedRecipes?.itemNamesZh || {})
  }
  return names
}

// Freshest auction price per item for one auction house: the DungeonsForeverProf full scan (which also
// counts listed units) and live Auctionator reads made after opening that house. Auctionator's saved
// database mixes the faction and neutral houses, so reads made before any house was opened, and the saved
// snapshot, only fill items the faction house has no other price for.
function priceBook(c, snapshot, snapChar, now, house = 'faction') {
  const book = {}
  const offer = (id, e) => {
    const cur = book[id]
    if (!cur || (e.ageDays ?? Infinity) < (cur.ageDays ?? Infinity) || (e.live && (e.ageDays ?? Infinity) <= (cur.ageDays ?? Infinity))) book[id] = {...e, listed: cur?.listed ?? e.listed}
    else if (e.listed !== undefined && cur.listed === undefined) cur.listed = e.listed
  }
  const neutral = house === 'neutral'
  const scan = snapChar?.savedRecipes?.[neutral ? 'ahScanNeutral' : 'ahScan']
  for (const [k, [p, q]] of Object.entries(scan?.prices || {})) {
    offer(k, {copper: p, source: 'DungeonsForeverProf full scan', ageDays: scan.at ? Math.round((now - scan.at) / 864) / 100 : null, ...(typeof q === 'number' ? {listed: q} : {})})
  }
  const sec = c?.sections?.[neutral ? 'pricesNeutral' : 'prices']
  if (sec?.data?.market === house) for (const p of sec.data.prices || []) {
    if (typeof p.min === 'number') offer(p.id, {copper: p.min, source: 'Auctionator (live addon read)', ageDays: p.ageDays ?? null, live: true})
  }
  if (!neutral) {
    for (const p of c?.sections?.pricesSaved?.data?.prices || []) {
      if (typeof p.min !== 'number' || book[p.id]) continue
      book[p.id] = {copper: p.min, source: 'Auctionator saved data (house unknown)', ageDays: p.ageDays ?? null}
    }
    const market = snapshot?.markets?.[snapChar?.market] || {}
    for (const [k, v] of Object.entries(market)) {
      if (!/^\d+$/.test(k) || book[k]) continue
      book[k] = {copper: v.copper, source: 'saved Auctionator snapshot', ageDays: v.scanDay ? Math.floor((now * 1000 - Date.parse(v.scanDay + 'T00:00:00Z')) / 864e5) : null}
    }
  }
  for (const v of Object.values(book)) { v.stale = v.ageDays === null || v.ageDays > STALE_PRICE_DAYS; delete v.live }
  return book
}

// Merchant discount from the legacy tree (以物易物 / Barter), read from its effect text.
function vendorDiscount(c) {
  for (const t of c?.sections?.legacy?.data?.trees || []) for (const n of t.nodes || []) {
    const m = n.rank > 0 && String(n.desc || '').match(/商人出售物品的金币价格降低(\d+)%|vendor prices? (?:are )?reduced by (\d+)%/i)
    if (m) {
      const pct = Number(m[1] || m[2])
      // The text may describe the full node; scale down when not every rank is bought.
      const share = n.max > 0 ? Math.min(1, n.rank / n.max) : 1
      return {fraction: pct * share / 100, from: n.name, rank: n.rank, maxRank: n.max}
    }
  }
  return null
}

// Vendor sell price, vendor buy price (vendor-sold reagents only) and bind type from DungeonsForeverProf, plus live vendor prices.
function vendorFacts(c, snapChar) {
  const facts = {}
  const off = vendorDiscount(c)?.fraction || 0
  for (const [k, [sell, buy, bind]] of Object.entries(snapChar?.savedRecipes?.vendor || {})) facts[k] = {sell, buy: buy != null ? Math.ceil(buy * (1 - off)) : null, bop: bind === 1}
  for (const k of ['prices', 'pricesNeutral', 'pricesSaved']) for (const p of c?.sections?.[k]?.data?.prices || []) if (typeof p.vendor === 'number') facts[p.id] = {buy: null, bop: false, ...facts[p.id], sell: p.vendor}
  return facts
}

function quests(live, snapChar, args, now, questdb = null) {
  const [id, c] = pickCharacter(live, args)
  const feed = feedStatus(live, c, now)
  const sec = c?.sections?.quests
  const out = {character: id, feed, questieCompletedCount: snapChar?.questieCompleted?.length ?? null}
  if (!sec) return {...out, ...missing(c, 'quests', 'No quest log received yet for this character.')}
  const list = sec.data.quests.map(q => {
    const objectives = (q.objectives || []).map(o => ({
      text: o.text, done: o.done,
      ...(typeof o.need === 'number' ? {have: o.have, need: o.need, remaining: Math.max(0, o.need - (o.have || 0))} : {}),
    }))
    const state = q.failed ? 'failed' : (q.complete || q.readyForTurnIn) ? 'ready_to_turn_in' : 'in_progress'
    const zq = zh(args) ? questdb?.quests?.[q.id] : null
    return {id: q.id, title: zq?.zn || q.title, ...(zq?.zo ? {descriptionZh: zq.zo} : {}), level: q.level,
      zone: (zh(args) && questdb?.zonesZh?.[q.zone]) || q.zone, state, objectives}
  })
  return {...out, status: 'known', ...sectionMeta(sec, now), count: list.length,
    readyToTurnIn: list.filter(q => q.state === 'ready_to_turn_in').map(q => q.title), quests: list}
}

function professions(live, snapshot, args, now) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  const feed = feedStatus(live, c, now)
  const sec = c?.sections?.skills
  const names = itemNames(c, snapChar, args)
  const rname = recipeNamer(snapChar, args)
  const recipes = Object.fromEntries(Object.entries(recipeSets(c, snapChar)).map(([prof, r]) => [profName(prof, args), {
    ...sectionMeta(r, now), rank: r.data.rank ?? null, max: r.data.max ?? null, count: r.data.count,
    recipes: r.data.recipes.map(x => ({name: rname(x), item: x.item, itemName: names[x.item], makes: x.min === x.max ? x.min : [x.min, x.max],
      reagents: (x.mats || []).map(([mid, n]) => ({item: mid, name: names[mid], count: n}))})),
  }]))
  return {character: id, feed,
    skills: sec ? {status: 'known', ...sectionMeta(sec, now), list: sec.data.skills.map(k => ({...k, name: profName(k.name, args)}))}
      : missing(c, 'skills', 'No live skill list yet; skill levels arrive once the game runs with ForeverLink. Saved recipe lists do not include skill levels.'),
    recipes: Object.keys(recipes).length ? recipes : {status: 'unknown', reason: 'Open each profession window once in game to capture its recipes.'}}
}

function dungeonLog(live, snapshot, args, now) {
  const [id, c] = pickCharacter(live, args)
  const feed = feedStatus(live, c, now)
  const since = now - 60 * (args.sinceMinutes > 0 ? args.sinceMinutes : 240)
  const names = itemNames(c, snapshot?.characters?.find(x => x.id === id), args)
  const events = (c?.events || []).filter(e => (e.eventTime || e.observedAt) >= since).reverse().map(e => ({
    ...(e.kind === 'loot' ? {item: e.data.id, name: (zh(args) && names[e.data.id]) || e.data.name || names[e.data.id], count: e.data.count, instance: e.data.instance} : e.data),
    kind: e.kind, at: iso(e.eventTime || e.observedAt), source: e.source, ...(e.alsoSeenIn ? {alsoSeenIn: e.alsoSeenIn} : {}),
  }))
  const player = c?.sections?.player
  const lock = c?.sections?.lockouts
  const pos = c?.sections?.pos
  return {character: id, feed, location: player ? {...player.data.instance, zone: player.data.zone, ...sectionMeta(player, now)} : null,
    position: pos ? {...pos.data, ...sectionMeta(pos, now)} : null,
    events, lockouts: lock ? {...sectionMeta(lock, now), list: lock.data.lockouts} : missing(c, 'lockouts', 'No lockout list received yet.'),
    coverage: 'Encounters come from the addon and, when combat logging is on, the combat log. Loot is only the player\'s own. Trash kills are not tracked.'}
}

// Class tree names in talent-window order, for clients that only expose one combined trait tree.
const CLASS_TREES = {
  WARRIOR: [['武器', 'Arms'], ['狂怒', 'Fury'], ['防护', 'Protection']], PALADIN: [['神圣', 'Holy'], ['防护', 'Protection'], ['惩戒', 'Retribution']],
  HUNTER: [['野兽控制', 'Beast Mastery'], ['射击', 'Marksmanship'], ['生存', 'Survival']], ROGUE: [['刺杀', 'Assassination'], ['战斗', 'Combat'], ['敏锐', 'Subtlety']],
  PRIEST: [['戒律', 'Discipline'], ['神圣', 'Holy'], ['暗影', 'Shadow']], SHAMAN: [['元素', 'Elemental'], ['增强', 'Enhancement'], ['恢复', 'Restoration']],
  MAGE: [['奥术', 'Arcane'], ['火焰', 'Fire'], ['冰霜', 'Frost']], WARLOCK: [['痛苦', 'Affliction'], ['恶魔学识', 'Demonology'], ['毁灭', 'Destruction']],
  DRUID: [['平衡', 'Balance'], ['野性战斗', 'Feral Combat'], ['恢复', 'Restoration']],
}

function vendorFlips(live, snapshot, args, now) {
  const [id] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id)
  const useZh = zh(args)
  const list = f => ({
    fullScanAt: iso(f.fullScanAt), auctionatorLatestDay: f.auctionatorLatestDay, itemsCompared: f.compared, found: f.found,
    items: f.items.map(x => ({item: x.item, name: (useZh && x.nameZh) || x.name || x.nameZh, auctionEach: x.auction, vendorSellEach: x.vendorSell,
      profitEach: x.profitEach, ...(x.listed != null ? {listedAtScan: x.listed} : {}), source: x.source, seen: x.seen})),
  })
  const f = snapshot?.vendorFlips?.[snapChar?.market], nf = snapshot?.vendorFlipsNeutral?.[snapChar?.market]
  const buy = f ? list(f) : {status: 'unknown', reason: 'No auction scan in the saved data yet. Scan in game, then /reload so the scan is written to disk.'}
  const buyNeutral = nf ? list(nf) : {status: 'unknown', reason: 'No full scan of a neutral auction house saved yet.'}
  const plan = craftPlan(live, snapshot, {...args, sort: 'vendor'}, now)
  const crafts = (plan.plans || []).filter(p => p.vendorBreakEven && p.copper.vendorProfitBuyingAll > 0).map(p => ({
    profession: p.profession, recipe: p.recipe, product: p.product.name, perCraft: p.product.perCraft,
    reagentCost: p.copper.allReagentsCost, vendorReturn: p.copper.vendorProductsNet, profitPerCraft: p.copper.vendorProfitBuyingAll,
    reagents: p.reagents.map(r => ({name: r.name, need: r.need, unitCost: r.unitCost}))}))
  return {character: id, buyAndVendor: buy, buyAtNeutralAndVendor: buyNeutral, craftAndVendor: crafts,
    notes: 'Copper amounts. Prices are the lowest listing at scan time, not a live view: check the price in game before buying. No auction cut applies when selling to a vendor. Scans reach this tool only after /reload, logout or exit.'}
}

function talents(live, snapshot, args, now) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const sec = c?.sections?.talents
  const leg = c?.sections?.legacy
  const legacy = leg ? {...sectionMeta(leg, now), availablePoints: leg.data.available ?? null, totalPoints: leg.data.total ?? null,
    trees: (leg.data.trees || []).map(t => {
      const rows = [...new Set(t.nodes.map(n => n.y))].sort((a, b) => a - b)
      const cols = [...new Set(t.nodes.map(n => n.x))].sort((a, b) => a - b)
      return {tree: t.name, spent: t.spent, nodes: t.nodes.map(n => ({name: n.name ?? null, rank: n.rank, maxRank: n.max,
        row: rows.indexOf(n.y) + 1, column: cols.indexOf(n.x) + 1, ...(n.needSpent ? {needsPointsInTree: n.needSpent} : {}),
        effect: n.desc ?? null}))}
    })} : missing(c, 'legacy', 'No legacy tree received yet (needs the ForeverLink version that reports it, then /reload).')
  if (!sec) return {character: id, ...missing(c, 'talents', 'No talents received yet (needs the ForeverLink version that reports talents, then /reload).'), legacy}
  const d = sec.data
  const job = c?.sections?.player?.data?.class ?? snapshot?.characters?.find(x => x.id === id)?.job
  // Combined trait trees have no tree boundaries we can trust: sort talents into their class tree by name
  // (DungeonsForeverClass data, uploaded with the snapshot).
  const known = snapshot?.talentTrees?.[job]
  const regroup = g => {
    if (!known) return g
    const all = g.trees.flatMap(t => t.talents)
    const trees = known.map(k => ({name: zh(args) ? k.name : k.nameEn, points: 0, talents: []}))
    const unmatched = []
    for (const x of all) {
      const i = known.findIndex(k => k.nodes[x.name])
      if (i < 0) { unmatched.push(x); continue }
      const [row, col] = known[i].nodes[x.name]
      trees[i].points += x.rank
      trees[i].talents.push({...x, tier: row, col})
    }
    if (unmatched.length > all.length / 2) return g
    for (const t of trees) t.talents.sort((a, b) => a.tier - b.tier || a.col - b.col)
    return {...g, trees, ...(unmatched.length ? {unmatched: unmatched.map(x => ({talent: x.name, rank: x.rank}))} : {})}
  }
  const groups = (d.groups || []).map(regroup).map(g => ({group: g.group, active: g.group === d.active, ...(g.unmatched ? {unmatched: g.unmatched} : {}),
    build: g.trees.map(t => t.points).join('/'),
    trees: g.trees.map((t, i) => ({tree: t.name ?? CLASS_TREES[job]?.[i]?.[zh(args) ? 0 : 1] ?? null, points: t.points,
      talents: t.talents.map(x => ({talent: x.name, rank: x.rank, maxRank: x.max, row: x.tier, column: x.col}))}))}))
  return {character: id, ...sectionMeta(sec, now), unspentPoints: d.unspent ?? null, activeGroup: d.active, groups, legacy}
}

function reputation(live, snapshot, args, now) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const sec = c?.sections?.rep
  if (!sec) return {character: id, ...missing(c, 'rep', 'No reputation received yet (needs the ForeverLink version that reports reputation, then /reload).')}
  const term = String(args.faction || '').trim().toLowerCase()
  const factions = (sec.data.factions || []).filter(f => !term || String(f.name).toLowerCase().includes(term)).map(f => {
    const span = f.max != null && f.min != null ? f.max - f.min : null
    return {faction: f.name, ...(f.group ? {group: f.group} : {}), standing: f.label ?? f.standing,
      progress: span ? {have: f.value - f.min, need: span, toNext: f.max - f.value} : null}
  })
  return {character: id, ...sectionMeta(sec, now), factions,
    ...(sec.data.collapsed?.length ? {collapsedGroups: sec.data.collapsed, note: 'Factions inside these groups are hidden because the group is collapsed in the reputation panel; expand it in game to include them.'} : {})}
}

function savedBags(snapChar, snapshot) {
  if (!snapChar?.bags) return null
  const have = {}
  for (const slots of Object.values(snapChar.bags)) for (const x of slots || []) have[x.id] = (have[x.id] || 0) + x.count
  const t = Object.entries(snapshot?.savedUTC || {}).find(([k]) => k === snapChar.id.split('-')[0] + '-BagBrother')?.[1]
  return {have, meta: {source: 'savedvariables:BagBrother', savedAt: t || null, note: 'Bags as of the last /reload, logout or exit.'}}
}

// Recipes that only work at one spot in the world. Left out of plans and of self-crafted
// intermediates unless asked for, so a plan never quietly depends on travelling there.
const LOCATION_BOUND = [
  {ids: [14891], names: ['Smelt Dark Iron', '熔炼黑铁'], zh: '黑石深渊的黑铁熔炉', en: 'the Black Forge in Blackrock Depths'},
]
const boundPlace = (x, rname) => LOCATION_BOUND.find(b => b.ids.includes(x.id) || b.names.includes(x.name) || b.names.includes(rname(x)))

const RANKS = {
  profit: p => p.copper?.bestProfitBuyingAll,
  own_mats: p => (p.canCraftNow > 0 ? 1e12 : 0) + (p.copper?.profitVsSellingReagents ?? -1e12),
  vendor: p => p.copper?.vendorProfitBuyingAll,
  neutral: p => p.copper?.neutralProfitBuyingAll,
}

function craftPlan(live, snapshot, args, now) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  const feed = feedStatus(live, c, now)
  const qty = args.quantity > 0 ? Math.max(1, Math.floor(args.quantity)) : 1
  const bagSec = c?.sections?.bags
  const saved = bagSec ? null : savedBags(snapChar, snapshot)
  const have = bagSec ? Object.fromEntries((bagSec.data?.items || []).map(([i, n]) => [i, n])) : saved?.have || {}
  const book = priceBook(c, snapshot, snapChar, now)
  const nbook = priceBook(c, snapshot, snapChar, now, 'neutral')
  const facts = vendorFacts(c, snapChar)
  const names = itemNames(c, snapChar, args)
  const rname = recipeNamer(snapChar, {})
  const sets = recipeSets(c, snapChar)
  const filter = (args.recipe || '').toLowerCase()
  const rank = RANKS[args.sort] ? args.sort : 'profit'
  const priceOf = p => (p ? {copper: p.copper, ageDays: p.ageDays, stale: p.stale, source: p.source, ...(p.listed !== undefined ? {listed: p.listed} : {})} : null)
  // Intermediates the character can make (bars, powders, tubes...): every known recipe by product.
  const makers = {}
  const withBound = !!args.includeLocationBound
  for (const [prof, r] of Object.entries(sets)) for (const x of r.data.recipes || []) {
    if (!withBound && boundPlace(x, rname)) continue
    const mats = (x.mats || []).filter(m => Array.isArray(m) && m[0] > 0 && m[1] > 0)
    if (x.item && mats.length && mats.length === (x.mats || []).length) (makers[x.item] ||= []).push({prof, x, mats, makes: ((x.min || 1) + (x.max || x.min || 1)) / 2})
  }
  // Cheapest way to get one unit: vendor, auction minimum, or crafting it from cheaper parts (up to 4 levels).
  const memo = new Map()
  const unitCost = (item, depth = 0, path = new Set()) => {
    const key = item
    if (depth === 0 && memo.has(key)) return memo.get(key)
    const ah = book[item], vbuy = facts[item]?.buy
    let best = null
    if (vbuy) best = {copper: vbuy, source: 'vendor'}
    if (ah && (!best || ah.copper < best.copper)) best = {copper: ah.copper, source: 'auction'}
    if (depth < 4 && !path.has(item)) {
      const next = new Set(path).add(item)
      for (const m of makers[item] || []) {
        let sum = 0, parts = []
        for (const [mid, n] of m.mats) {
          const c = unitCost(mid, depth + 1, next)
          if (!c) { sum = null; break }
          sum += c.copper * n
          parts.push({item: mid, per: n / m.makes, cost: c})
        }
        if (sum === null) continue
        const each = Math.ceil(sum / m.makes)
        if (!best || each < best.copper) best = {copper: each, source: 'craft', via: zh(args) ? rname(m.x) : m.x.name, parts}
      }
    }
    if (depth === 0) memo.set(key, best)
    return best
  }
  // Flatten a cost tree into the things actually bought (or already owned), per one unit.
  const rawOf = (item, qtyEach, cost, acc) => {
    if (cost?.source === 'craft') for (const p of cost.parts) rawOf(p.item, qtyEach * p.per, p.cost, acc)
    else { const a = acc[item] ||= {item, name: names[item], need: 0, unitCost: cost ? {copper: cost.copper, source: cost.source} : null}; a.need += qtyEach }
    return acc
  }
  const plans = []
  const profTerm = String(args.profession || '').trim().toLowerCase()
  for (const [prof, r] of Object.entries(sets)) {
    if (profTerm && !prof.toLowerCase().includes(profTerm) && !String(profName(prof, {lang: 'zh'})).includes(profTerm)) continue
    for (const x of r.data.recipes) {
      if (filter && !String(x.name).toLowerCase().includes(filter) && !String(rname(x)).includes(args.recipe)) continue
      const bound = boundPlace(x, rname)
      if (bound && !withBound) continue
      const mats = (x.mats || []).filter(m => Array.isArray(m) && m[0] > 0 && m[1] > 0)
      if (!mats.length) continue
      const incomplete = mats.length !== (x.mats || []).length
      const makes = ((x.min || 1) + (x.max || x.min || 1)) / 2
      const reagents = mats.map(([mid, n]) => {
        const need = n * qty, owned = have[mid] || 0, ah = book[mid]
        const full = unitCost(mid)
        const cost = full ? {copper: full.copper, source: full.source, ...(full.via ? {craftWith: full.via} : {})} : null
        return {item: mid, name: names[mid], need, have: owned, toBuy: Math.max(0, need - owned), unitCost: cost, auction: priceOf(ah),
          resaleEach: ah ? ah.copper : facts[mid]?.sell ?? null, _full: full}
      })
      const out = book[x.item], nout = nbook[x.item], f = facts[x.item] || {}
      const product = {item: x.item, name: names[x.item], perCraft: makes, total: makes * qty, auction: priceOf(out),
        ...(nout ? {neutralAuction: priceOf(nout)} : {}), vendorSellEach: f.sell ?? null, bindOnPickup: !!f.bop}
      const missingPrices = [...reagents.filter(m => !m.unitCost).map(m => m.item), ...(out || f.sell ? [] : [x.item])]
      const stalePrices = [...reagents.filter(m => m.unitCost?.source === 'auction' && m.auction?.stale).map(m => m.item), ...(out?.stale ? [x.item] : [])]
      const raw = Object.values(reagents.reduce((acc, m) => rawOf(m.item, m.need, m._full, acc), {}))
        .map(m => ({...m, need: Math.round(m.need * 100) / 100}))
      for (const m of reagents) delete m._full
      const plan = {profession: profName(prof, args), recipe: zh(args) ? rname(x) : x.name, recipeSource: r.source, product, reagents,
        ...(raw.length !== reagents.length || reagents.some(m => m.unitCost?.source === 'craft') ? {rawMaterials: raw} : {}),
        ...(bound ? {onlyAt: bound[zh(args) ? 'zh' : 'en']} : {}),
        canCraftNow: Math.min(...mats.map(([mid, n]) => Math.floor((have[mid] || 0) / n))),
        missingPrices, stalePrices, ...(incomplete ? {warning: 'Some reagent counts were unreadable; totals cover the readable reagents only.'} : {})}
      if (!missingPrices.length) {
        const reagentCost = reagents.reduce((s, m) => s + m.unitCost.copper * m.need, 0)
        const buyCost = reagents.reduce((s, m) => s + m.unitCost.copper * m.toBuy, 0)
        const sellReagentsNet = Math.floor(reagents.reduce((s, m) => s + (m.resaleEach || 0) * m.need, 0) * (1 - AH_CUT))
        const ahNet = out && !f.bop ? Math.floor(out.copper * makes * qty * (1 - AH_CUT)) : null
        const vendorNet = typeof f.sell === 'number' ? Math.floor(f.sell * makes * qty) : null
        const neutralNet = nout && !f.bop ? Math.floor(nout.copper * makes * qty * (1 - NEUTRAL_AH_CUT)) : null
        const best = Math.max(ahNet ?? -Infinity, vendorNet ?? -Infinity)
        const outlet = ahNet !== null && ahNet >= (vendorNet ?? -Infinity) ? 'auction' : 'vendor'
        plan.copper = {buyMissingReagents: buyCost, allReagentsCost: reagentCost, sellReagentsInsteadNet: sellReagentsNet,
          sellProductsNet: ahNet, vendorProductsNet: vendorNet, bestOutlet: outlet,
          profitVsSellingReagents: best - sellReagentsNet, bestProfitBuyingAll: best - reagentCost,
          profitIfBuyingAllReagents: ahNet === null ? null : ahNet - reagentCost,
          vendorProfitBuyingAll: vendorNet === null ? null : vendorNet - reagentCost,
          ...(neutralNet !== null ? {neutralProductsNet: neutralNet, neutralProfitBuyingAll: neutralNet - reagentCost} : {})}
        plan.verdict = best - reagentCost > 0 ? (outlet === 'vendor' ? 'buy_craft_vendor' : 'buy_craft_auction')
          : best - sellReagentsNet > 0 ? 'craft_own_mats_only' : 'sell_reagents_instead'
        if (vendorNet !== null) plan.vendorBreakEven = vendorNet >= reagentCost
      }
      plans.push(plan)
    }
  }
  const score = p => RANKS[rank](p) ?? -Infinity
  plans.sort((a, b) => score(b) - score(a))
  const priced = plans.filter(p => p.copper)
  return {character: id, feed, quantity: qty, rankedBy: rank,
    counts: {recipes: plans.length, priced: priced.length,
      profitableBuyingAll: priced.filter(p => p.copper.bestProfitBuyingAll > 0).length,
      vendorFlips: priced.filter(p => p.copper.vendorProfitBuyingAll > 0).length},
    bags: bagSec ? sectionMeta(bagSec, now) : saved ? saved.meta : missing(c, 'bags', 'No bag contents received yet.'),
    assumptions: {
      merchantDiscount: (d => d ? `${Math.round(d.fraction * 1000) / 10}% off merchant prices from ${d.from} ${d.rank}/${d.maxRank} (legacy tree), applied to vendor-bought reagents` : 'none detected')(vendorDiscount(c)),
      auctionHouseCut: `${AH_CUT * 100}% of the sale price (Auctionator's constant; Forever's rate not yet confirmed)`,
      neutralAuctionHouse: `neutralAuction and neutral* amounts are for selling at a neutral auction house (Gadgetzan, Booty Bay, Everlook), which keeps ${NEUTRAL_AH_CUT * 100}% of the sale; reagents are still priced at the faction house. Neutral prices come from scans made there only.${snapChar?.savedRecipes?.ahScanNeutral ? '' : ' No neutral scan saved yet.'}`,
      deposit: 'Not included: it depends on duration and vendor price and is refunded when the item sells.',
      prices: 'Auction prices are the lowest listing last seen at that auction house (freshest of Auctionator and the DungeonsForeverProf full scan), not sale prices; listed is how many units were up at that scan. stale means older than 3 days or unknown age.',
      reagents: 'Each reagent is costed at the cheapest of its auction minimum, a vendor that sells it, or crafting it yourself from your own known recipes (source craft, up to 4 levels deep, e.g. bars into tubes); rawMaterials lists what you then actually buy.',
      vendor: 'Vendor sale is instant and risk-free; vendorBreakEven true means buying every reagent and selling the result to a vendor does not lose money.',
      bank: 'Reagents in the bank are not counted unless the bank was opened this session.'},
    plans: plans.slice(0, args.recipe || args.profession ? 25 : 15),
    ...(plans.length ? {} : {status: 'unknown', reason: Object.keys(sets).length ? 'No recipe matched.' : 'Open each profession window once in game to capture its recipes.'})}
}

export function liveQuery(snapshot, live, name, args = {}, now = Date.now() / 1000, questdb = null) {
  const id = args.id || defaultCharacter(live, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  if (name === 'live_status') {
    const [cid, c] = pickCharacter(live, args, snapshot)
    const sections = Object.fromEntries(Object.entries(c?.sections || {}).map(([k, s]) => [k, sectionMeta(s, now)]))
    for (const [k, r] of Object.entries(c?.recipes || {})) sections['recipes:' + k] = sectionMeta(r, now)
    return {character: cid, feed: feedStatus(live, c, now), sections, unavailable: c?.unavailable || {},
      recentErrors: (c?.errors || []).slice(-5), client: c?.client?.data || null, probe: live?.probe || null,
      characters: Object.keys(live?.characters || {})}
  }
  if (name === 'quests') return quests(live, snapChar, {...args, id}, now, questdb)
  if (name === 'professions') return professions(live, snapshot, args, now)
  if (name === 'dungeon_log') return dungeonLog(live, snapshot, {...args, id}, now)
  if (name === 'craft_plan') return craftPlan(live, snapshot, args, now)
  if (name === 'vendor_flips') return vendorFlips(live, snapshot, {...args, id}, now)
  if (name === 'talents') return talents(live, snapshot, {...args, id}, now)
  if (name === 'reputation') return reputation(live, snapshot, {...args, id}, now)
  throw Error('Invalid query')
}
