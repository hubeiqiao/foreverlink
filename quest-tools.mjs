// quest_chain: where the character stands in a quest chain, using QuestieDB data decoded on the Mac
// (questdb.py), the Questie completed-quest history (snapshot) and the live quest log (ForeverLink).

const RACE_BIT = {Human: 1, Orc: 2, Dwarf: 3, NightElf: 4, Scourge: 5, Undead: 5, Tauren: 6, Gnome: 7, Troll: 8}
const CLASS_BIT = {WARRIOR: 1, PALADIN: 2, HUNTER: 3, ROGUE: 4, PRIEST: 5, SHAMAN: 7, MAGE: 8, WARLOCK: 9, DRUID: 11}
const MAX_STEPS = 40

// Common names players use for attunement chains, mapped to the chain's last quest per faction.
const ALIASES = [
  {words: ['onyxia', 'ony', 'drakefire'], Alliance: 6502, Horde: 6602},
  {words: ['molten core', 'attunement to the core'], Alliance: 7848, Horde: 7848},
  {words: ['ubrs', 'upper blackrock', 'seal of ascension'], Alliance: 4742, Horde: 4742},
  {words: ['blackwing', 'bwl'], Alliance: 7761, Horde: 7761},
]

export const questTools = [{
  name: 'quest_chain',
  title: 'Quest chain progress',
  description: 'Use when the player asks how far they are in a quest chain or attunement (for example Onyxia, UBRS key, Molten Core, class quests) or where to go next. Pass an English quest name from any step, a quest ID, or onyxia / ubrs / molten core / blackwing. Returns every step for this character\'s race and class with done / in log / available / locked, and for the next steps the quest giver, zone and map coordinates.',
  inputSchema: {type: 'object', properties: {
    id: {type: 'string', description: 'Character id from summary. Omit for the character currently or last played.'},
    quest: {type: 'string', description: 'English quest name (part is fine), quest ID, or onyxia / ubrs / molten core / blackwing.'},
  }, required: ['quest'], additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
}]
export const questToolNames = new Set(questTools.map(t => t.name))

const bit = n => (n ? 2 ** (n - 1) : 0)
const has = (mask, b) => !mask || !b || Math.floor(mask / b) % 2 === 1

function who(snapChar, liveChar) {
  const p = liveChar?.sections?.player?.data
  return {
    level: p?.level ?? snapChar?.level ?? null,
    raceBit: bit(RACE_BIT[String(p?.race ?? snapChar?.race ?? '').replace(/\s/g, '')]),
    classBit: bit(CLASS_BIT[p?.class ?? snapChar?.job]),
    faction: p?.faction ?? snapChar?.faction ?? null,
  }
}

function place(db, ref) {
  if (!ref) return null
  const out = []
  for (const n of ref.npc || []) {
    const e = db.npcs[n]
    if (e) out.push({npc: e.n, ...(e.t ? {title: e.t} : {}), zone: e.at?.[0] ?? null, x: e.at?.[1] ?? null, y: e.at?.[2] ?? null})
  }
  for (const o of ref.obj || []) {
    const e = db.objects[o]
    if (e) out.push({object: e.n, zone: e.at?.[0] ?? null, x: e.at?.[1] ?? null, y: e.at?.[2] ?? null})
  }
  for (const i of ref.item || []) {
    const e = db.items[i]
    if (e) out.push({item: e.n, droppedBy: (e.d || []).map(n => db.npcs[n]).filter(Boolean).map(x => ({npc: x.n, zone: x.at?.[0] ?? null}))})
  }
  return out.slice(0, 4)
}

export function questChain(db, snapshot, live, args, now = Date.now() / 1000, defaultId = null) {
  if (!db?.quests) return {status: 'unknown', reason: 'Quest data not uploaded yet. The Mac sync job publishes it from the QuestieDB addon.'}
  const id = args.id || defaultId
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  const liveChar = live?.characters?.[id] || null
  const me = who(snapChar, liveChar)
  const Q = db.quests
  const allowed = q => q && has(q.r, me.raceBit) && has(q.c, me.classBit)

  // Find the target quest.
  const term = String(args.quest || '').trim().toLowerCase()
  let target = /^\d+$/.test(term) ? Number(term) : null
  if (!target) {
    const alias = ALIASES.find(a => a.words.some(w => term.includes(w)))
    if (alias && me.faction && Q[alias[me.faction]]) target = alias[me.faction]
  }
  let candidates = []
  if (!target) {
    for (const [qid, q] of Object.entries(Q)) if (allowed(q) && q.n?.toLowerCase().includes(term)) candidates.push(Number(qid))
    candidates.sort((a, b) => (Q[b].n.toLowerCase() === term) - (Q[a].n.toLowerCase() === term) || (Q[a].l || 0) - (Q[b].l || 0))
    target = candidates[0] ?? null
  }
  if (!target || !Q[target]) return {character: id, status: 'not_found', reason: 'No quest for this character matched. Use the English quest name.'}

  const doneIds = new Set(snapChar?.questieCompleted || [])
  const isDone = q => doneIds.has(q)

  // Chain = prerequisites of the target (recursively) + quests that follow from it.
  const next = {}
  for (const [qid, q] of Object.entries(Q)) {
    if (!allowed(q)) continue
    for (const p of [...(q.p1 || []), ...(q.pg || [])]) (next[p] ||= new Set()).add(Number(qid))
    if (q.nx) (next[q.nx] ||= new Set())
  }
  const chain = new Set()
  const back = [target]
  while (back.length && chain.size < MAX_STEPS) {
    const q = back.pop()
    if (chain.has(q) || !allowed(Q[q])) continue
    chain.add(q)
    // p1 lists alternatives (any one unlocks the quest): follow the one already done, else the first.
    const alts = (Q[q].p1 || []).filter(p => allowed(Q[p]))
    back.push(...(Q[q].pg || []), ...(alts.filter(isDone).slice(0, 1).length ? alts.filter(isDone).slice(0, 1) : alts.slice(0, 1)))
  }
  const fwd = [target]
  while (fwd.length && chain.size < MAX_STEPS) {
    const q = fwd.shift()
    for (const n of [...(next[q] || []), ...(Q[q]?.nx ? [Q[q].nx] : [])]) {
      if (!chain.has(n) && allowed(Q[n])) { chain.add(n); fwd.push(n) }
    }
  }

  // Order prerequisites first, then by level.
  const order = []
  const seen = new Set()
  const visit = q => {
    if (seen.has(q)) return
    seen.add(q)
    for (const p of [...(Q[q].pg || []), ...(Q[q].p1 || [])]) if (chain.has(p)) visit(p)
    order.push(q)
  }
  ;[...chain].sort((a, b) => (Q[a].l || 0) - (Q[b].l || 0) || a - b).forEach(visit)

  // Character state.
  const logSec = liveChar?.sections?.quests
  const inLog = new Map((logSec?.data?.quests || []).map(q => [q.id, q]))
  const prereqOk = q => (!Q[q].p1?.length || Q[q].p1.some(isDone)) && (Q[q].pg || []).every(isDone)
  const steps = order.map(q => {
    const d = Q[q]
    let state
    if (isDone(q)) state = 'done'
    else if ((d.ex || []).some(isDone)) state = 'skipped_other_branch'
    else if (inLog.has(q)) state = inLog.get(q).complete || inLog.get(q).readyForTurnIn ? 'ready_to_turn_in' : 'in_log'
    else if (!prereqOk(q)) state = 'locked'
    else if (me.level !== null && d.rl && me.level < d.rl) state = 'needs_level'
    else state = 'available'
    return {quest: q, name: d.n, level: d.l, minLevel: d.rl, zone: d.z, state}
  })
  const focus = steps.filter(s => ['ready_to_turn_in', 'in_log', 'available', 'needs_level'].includes(s.state)).slice(0, 3).map(s => {
    const d = Q[s.quest]
    const log = inLog.get(s.quest)
    return {...s, objective: d.o,
      ...(s.state === 'available' || s.state === 'needs_level' ? {pickUpFrom: place(db, d.s)} : {}),
      turnInTo: place(db, d.f),
      ...(log ? {progress: (log.objectives || []).map(o => ({text: o.text, done: o.done, have: o.have, need: o.need}))} : {})}
  })
  const questieSaved = snapshot?.savedUTC?.[String(id).split('-')[0] + '-Questie'] ?? null
  return {
    character: id, level: me.level, target: {quest: target, name: Q[target].n},
    ...(candidates.length > 1 ? {otherMatches: candidates.slice(1, 6).map(q => ({quest: q, name: Q[q].n, level: Q[q].l}))} : {}),
    doneCount: steps.filter(s => s.state === 'done').length, stepCount: steps.length,
    next: focus, steps,
    sources: {
      completed: {from: 'Questie completed-quest history', savedAt: questieSaved, note: 'Updates at /reload, logout or exit; quests turned in since then show as not done.'},
      questLog: logSec ? {from: 'ForeverLink live quest log', eventTime: logSec.eventTime ? new Date(logSec.eventTime * 1000).toISOString() : null}
        : {status: 'unknown', note: 'No live quest log yet, so in-log quests show as available or locked.'},
      chain: {from: db.source, build: db.build, note: 'Coordinates are map percentages (x, y); null inside dungeons.'},
    },
  }
}
