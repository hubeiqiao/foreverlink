// Computed findings for "review my fight" and "review our wipe". Everything here is arithmetic on the
// recorded encounter summaries: what happened, how long, how much. Judging a cause is left to the reader.
const COMPARED = 8        // earlier pulls of the same boss
const FINDINGS = 5
const SHORT_PULL = 30     // seconds; shorter pulls say little about a build or a cast rate
const CAST_ROWS = 12      // combat_history.py keeps this many abilities by cast count
const IDLE_GAP = 2.5
const FALSE_START = 10    // seconds; not even one mana window or cooldown cycle, and a real wipe this short has deaths
const ATTEMPTS = 10
const REVIVE_PET = 982
const TAKEN_ROWS = 8       // combat_history.py keeps this many sources of damage taken
const CHANGE = 0.15        // smaller moves between two pulls are called unchanged

const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : undefined
const label = s => String(s ?? '').normalize('NFKC').trim().toLowerCase()
const percent = (part, whole) => whole > 0 ? round(part * 100 / whole) : 0
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const present = value => Object.fromEntries(Object.entries(value).filter(([, x]) => x !== undefined && x !== null))
const FALSE_START_NOTE = `The pull failed within ${FALSE_START} s and no death was recorded: likely a reset or false start, not a wipe. Draw no advice from it.`
export const falseStart = row => row.success === false && row.duration < FALSE_START &&
  !(row.deaths || row.raid?.totals?.deaths || row.raid?.players?.some(p => p.deaths?.length))
export const samePull = (a, b) => a.id === b.id && (a.difficulty ?? null) === (b.difficulty ?? null)

const REVIEW_GUIDE = 'Computed from the recorded fight, largest first. Seconds count from the pull. secondsAffected is measured time in a state, ' +
  'not all of it lost. Fields starting with estimated are estimates by the method in estimate. They overlap, so never add them up. ' +
  'Cast and hit rates count only the time alive. dps and ownDps cover the whole fight, so after a death compare ownDpsWhileAlive, and name the death before any cast rate. ' +
  'sinceLastPull checks the problems computed from the previous pull against this one. When it is there, begin the answer with it: what improved, what did not, then what is new. ' +
  'not_tested and not_measured are no proof of a fix. What was advised in a chat is not recorded, so if another pull was discussed, read that pull by its encounter key. ' +
  'Only pulls with build similar are used for comparisons. onlyInReviewed and onlyInThisPull name what the build check found in one pull alone. Talents, gear, role, boss phases and other players’ actions are not recorded.'

// One pull with ranks of the same spell merged, so a trained rank does not look like another ability.
function profile(pull, familyOf) {
  const own = new Map()
  const entry = a => {
    const key = familyOf(a)
    if (!own.has(key)) own.set(key, {key, id: a.id, name: a.name, casts: 0, damage: 0})
    return own.get(key)
  }
  for (const a of pull.casts?.abilities ?? []) {
    const e = entry(a)
    e.casts += a.casts ?? 0
    if (Number.isFinite(a.firstAt)) e.firstAt = Math.min(e.firstAt ?? Infinity, a.firstAt)
  }
  for (const a of pull.abilities ?? []) if (!a.pet) entry(a).damage += a.damage ?? 0
  const listed = pull.casts?.abilities ?? []
  const idle = pull.casts?.idleSeconds
  const damage = pull.damage ?? 0, petDamage = pull.petDamage ?? 0
  return {pull, own, damage, petDamage, dps: (damage + petDamage) / pull.duration,
    // The most casts an unlisted ability can have had.
    unlisted: !pull.casts ? null : listed.length < CAST_ROWS ? 0 : Math.min(...listed.map(a => a.casts)),
    activeSeconds: Number.isFinite(idle) ? Math.max(1, pull.duration - idle) : null}
}

function buildDifferences(reviewed, earlier) {
  const out = []
  if (reviewed.petDamage > 0 !== earlier.petDamage > 0) {
    out.push({what: 'pet damage', recordedOnlyIn: reviewed.petDamage > 0 ? 'reviewed' : 'earlier'})
  }
  for (const [side, a, b] of [['reviewed', reviewed, earlier], ['earlier', earlier, reviewed]]) {
    for (const e of a.own.values()) {
      const signature = e.damage >= a.damage * 0.1 && e.damage > 0 ||
        e.casts >= 5 && e.casts >= (a.pull.casts?.total ?? Infinity) * 0.15
      if (signature && !b.own.has(e.key)) out.push({what: e, recordedOnlyIn: side})
    }
  }
  return out
}

function deadTime(pull) {
  const {longestGapAt: from, longestGapSeconds: gap} = pull.casts ?? {}
  if (!Number.isFinite(from) || !Number.isFinite(gap)) return null
  // No action follows a death until the player is back up, so the gap around it measures the time dead.
  const death = (pull.taken?.killedBy ?? []).find(k => k.at >= from - 1 && k.at < from + gap)
  return death ? {seconds: Math.max(0, from + gap - death.at), idle: Math.max(0, Math.min(from + gap - death.at, gap - IDLE_GAP)),
    at: death.at, untilEnd: from + gap >= pull.duration - 1} : null
}

// Seconds the player was alive, or null when a death left no measurable gap. A rate over the whole fight would call
// the time dead a mistake in casting.
function aliveSeconds(pull) {
  if (!(pull.deaths > 0)) return pull.duration
  const dead = deadTime(pull)
  return dead && pull.deaths === 1 ? Math.max(1, pull.duration - dead.seconds) : null
}

const manaUnder = ({mana, duration}, dead, limit, since = 0) => {
  const end = dead?.untilEnd ? dead.at : duration
  return round(mana.pct.reduce((sum, v, i) => sum + (v === null || v >= limit ? 0
    : Math.max(0, Math.min(end, (i + 1) * mana.bucketSeconds) - Math.max(since, i * mana.bucketSeconds))), 0))
}
const idleAlive = (casts, dead) => (casts?.idleSeconds ?? 0) - (dead?.idle ?? 0)

function personalFindings(now, earlier, similar, best, {job, named}) {
  const {pull, own, activeSeconds} = now
  const {duration, casts, mana, taken, threat} = pull
  const findings = []
  const perActive = activeSeconds && now.damage / activeSeconds
  const name = e => named(e).name
  // seconds ranks a finding. Those without a size go last, in the order added here.
  // about: the abilities a finding is about, by family, so the next pull can be checked for them.
  const add = (code, seconds, data, keep = false, about = []) => findings.push({seconds: seconds ?? -1, keep, about, row: present({code, ...data})})
  const lostDamage = damage => ({estimatedDamage: Math.round(damage), ...(perActive > 0 ? {estimatedSeconds: round(damage / perActive)} : {})})
  const byDamage = damage => perActive > 0 ? damage / perActive : 0

  const dead = deadTime(pull)
  const alive = aliveSeconds(pull), bestAlive = best && aliveSeconds(best.pull)
  const died = pull.deaths > 0 || best?.pull.deaths > 0
  // Pet damage goes on for a while after a death or stops with it, so the shorter time never invents a loss.
  const petSeconds = alive ?? duration, bestPetDps = best ? best.petDamage / best.pull.duration : 0
  if (pull.deaths > 0) {
    const damage = dead && perActive ? dead.seconds * perActive : null
    add('died', dead?.seconds, {deaths: pull.deaths, atSeconds: (taken?.killedBy ?? []).map(k => k.at),
      killedBy: (taken?.killedBy ?? []).map(name),
      ...(dead ? {secondsAffected: round(dead.seconds), untilEnd: dead.untilEnd} : {timeDead: 'not measurable from this record'}),
      ...(alive === null && best ? {castRates: 'Not compared with other pulls, because the time dead is unknown.'} : {}),
      ...(damage ? {estimatedDamage: Math.round(damage), estimate: 'time without an action after the death x own damage per active second'} : {})}, true)
  }

  if (pull.petDeaths > 0 || own.get('revive')?.casts) {
    const revive = own.get('revive')
    const lost = best && best.petDamage > 0 ? (bestPetDps - now.petDamage / petSeconds) * petSeconds : 0
    add('pet_died', lost > 0 ? byDamage(lost) : null, {petDeaths: pull.petDeaths ?? 0, note: uncountedPetDeath(pull), revives: revive?.casts,
      firstReviveAtSeconds: revive?.firstAt, petDamageSharePct: percent(now.petDamage, now.damage + now.petDamage),
      ...(lost > 0 ? {...lostDamage(lost), estimate: `pet damage per second below your best similar pull x ${alive && alive < duration ? 'time alive' : 'duration'}`} : {})}, true)
  } else if (best && best.petDamage > 0 && now.petDamage / petSeconds < bestPetDps * 0.85) {
    const lost = (bestPetDps - now.petDamage / petSeconds) * petSeconds
    add('lower_pet_damage', byDamage(lost), {petDps: round(now.petDamage / petSeconds), bestPullPetDps: round(best.petDamage / best.pull.duration),
      ...lostDamage(lost), estimate: `pet damage per second below your best similar pull x ${alive && alive < duration ? 'time alive' : 'duration'}`})
  } else if (['HUNTER', 'WARLOCK'].includes(job) && !now.petDamage) {
    add('no_pet_damage', null, {note: 'No pet damage was recorded. This can be a build choice.'})
  }

  if (mana?.pct?.length) {
    // Windows count only inside the fight, and from the moment mana first fell under 10%.
    const under10 = manaUnder(pull, dead, 10, mana.below10At ?? 0), under20 = manaUnder(pull, dead, 20)
    if (Number.isFinite(mana.below10At) || under20 >= 30) {
      add('low_mana', under10 || under20, {firstUnder10AtSeconds: mana.below10At, secondsUnder10: under10, secondsUnder20: under20,
        secondsAffected: under10 || under20, minPct: mana.minPct, manaGains: mana.gains && {count: mana.gains.count, total: mana.gains.total},
        estimate: `mana is sampled once per ${mana.bucketSeconds} s window. No damage is estimated because damage over time is not recorded`})
    }
  }

  const outOfMana = Number.isFinite(mana?.below10At) ? {note: 'Mana fell under 10% in this fight, so there may have been no mana for more casts.'} : null
  const idle = idleAlive(casts, dead)
  if (idle >= 5) {
    add('idle_time', idle, {idleSeconds: round(idle), activePct: casts.activePct, secondsAffected: round(idle),
      ...(dead ? {timeDeadExcluded: true} : pull.deaths > 0 ? {timeDeadIncluded: true} : {}),
      ...(dead ? {} : {longestGapSeconds: casts.longestGapSeconds, longestGapAtSeconds: casts.longestGapAt}),
      bestPullActivePct: best?.pull.casts?.activePct,
      ...(perActive > 0 ? {ownDamagePerActiveSecond: round(perActive), estimatedDamage: Math.round(idle * perActive),
        estimate: 'upper bound: idle seconds x own damage per active second. Movement, channels and empty mana also read as idle'} : {})})
  }

  if (best && alive && bestAlive) {
    const minutes = alive / 60, bestMinutes = bestAlive / 60
    const fewer = [], late = []
    for (const e of own.values()) {
      const b = best.own.get(e.key)
      if (!b?.casts || !e.casts) continue
      const missing = b.casts / bestMinutes * minutes - e.casts
      if (e.damage > 0 && missing >= 3 && e.casts / minutes < b.casts / bestMinutes * 0.85) {
        fewer.push([missing * e.damage / e.casts, {id: e.id, ability: name(e), casts: e.casts, castsPerMinute: round(e.casts / minutes, 2),
          bestPullCastsPerMinute: round(b.casts / bestMinutes, 2), estimatedMissingCasts: round(missing)}, e.key])
      }
      const delay = e.firstAt - b.firstAt
      if (b.firstAt <= 20 && delay >= 10 && !(dead?.at < e.firstAt)) {
        const damage = e.damage > 0 ? delay * e.damage / Math.max(1, alive - e.firstAt) : 0
        late.push([damage, delay, {id: e.id, ability: name(e), firstUseAtSeconds: e.firstAt, bestPullFirstUseAtSeconds: b.firstAt}, e.key])
      }
    }
    for (const [damage, data, key] of fewer.sort((a, b) => b[0] - a[0]).slice(0, 2)) {
      add('fewer_casts', byDamage(damage), {...data, ...lostDamage(damage),
        estimate: 'missing casts against your best similar pull x damage per cast in this fight. Extra casts of other abilities are not subtracted',
        ...(died ? {timeDeadExcluded: true} : {}), ...outOfMana}, false, [{key, name: data.ability}])
    }
    for (const [damage, delay, data, key] of late.sort((a, b) => b[0] - a[0] || b[1] - a[1]).slice(0, 1)) {
      add('late_first_use', damage ? byDamage(damage) : null, {...data, delaySeconds: round(delay),
        ...(damage ? {...lostDamage(damage), estimate: 'delay x this ability’s damage per second after its first use'} : {})}, false, [{key, name: data.ability}])
    }
  }

  if (similar.length && now.unlisted !== null && alive) {
    const unused = new Map()
    for (const p of similar) for (const e of p.own.values()) if (e.casts && !own.has(e.key)) {
      const u = unused.get(e.key) ?? {key: e.key, id: e.id, ability: name(e), pulls: 0, casts: 0, seconds: 0, damage: 0}
      u.pulls++; u.casts += e.casts; u.seconds += aliveSeconds(p.pull) ?? p.pull.duration; u.damage += e.damage
      unused.set(e.key, u)
    }
    const rows = [...unused.values()].map(u => ({...u, expected: u.casts / u.seconds * alive}))
      .filter(u => u.pulls * 2 >= similar.length && u.expected >= 1 && u.expected > now.unlisted * 2)
      .map(u => ({...u, lost: u.expected * u.damage / u.casts})).sort((a, b) => b.lost - a.lost || b.expected - a.expected)
    // Without mana, an unused ability is not a loss.
    const damage = outOfMana ? 0 : rows.slice(0, 3).reduce((sum, u) => sum + u.lost, 0)
    if (rows.length) add('ability_not_used', damage ? byDamage(damage) : null, {
      abilities: rows.slice(0, 3).map(u => ({id: u.id, ability: u.ability, usedInPulls: u.pulls, estimatedCasts: round(u.expected)})),
      ...(now.unlisted ? {castsAtMost: now.unlisted} : {}),
      ...(damage ? {...lostDamage(damage), estimate: 'earlier cast rate x time alive x earlier damage per cast. Whatever was cast instead is not subtracted'} : {}), ...outOfMana},
    false, rows.slice(0, 3).map(u => ({key: u.key, name: u.ability})))
  }

  if (threat?.aggroCount > 0) {
    add('aggro_gained', null, {times: threat.aggroCount, maxThreatPct: threat.maxPct, note: 'Expected when tanking. Role is not recorded.'})
  }
  const hit = (taken?.abilities ?? []).filter(a => a.id !== 0 && a.hits >= 3 && a.damage >= taken.total * 0.15)
    .sort((a, b) => b.damage - a.damage)[0]
  if (hit) {
    const before = earlier.flatMap(p => (p.pull.taken?.abilities ?? []).filter(a => a.id === hit.id).map(a => [a.hits, aliveSeconds(p.pull) ?? p.pull.duration]))
    const seconds = before.reduce((sum, [, s]) => sum + s, 0)
    add('repeated_hits', null, {id: hit.id, ability: name(hit), hits: hit.hits, damage: hit.damage, damageTakenSharePct: percent(hit.damage, taken.total),
      hitsPerMinute: round(hit.hits * 60 / (alive ?? duration), 2),
      ...(seconds ? {earlierHitsPerMinute: round(before.reduce((sum, [n]) => sum + n, 0) * 60 / seconds, 2)} : {}),
      note: 'Whether these hits can be avoided is not recorded.'})
  }

  const bySize = (a, b) => b.seconds - a.seconds
  const kept = [...findings].sort((a, b) => b.keep - a.keep || bySize(a, b)).slice(0, FINDINGS)
  const shown = findings.filter(f => kept.includes(f)).sort(bySize)
  return {rows: shown.map(f => f.row), about: shown.map(f => f.about), more: findings.length - kept.length}
}

// A move smaller than 15% or than the floor of the measure is chance as easily as a change.
function verdict(last, now, {floor = 0, higherIsBetter = false} = {}) {
  const gain = higherIsBetter ? now - last : last - now
  return Math.abs(gain) < Math.max(floor, Math.abs(last) * CHANGE) || !gain ? 'unchanged' : gain > 0 ? 'improved' : 'worse'
}

// Each problem of the last pull, measured the same way in this one.
function checkAgain(row, about, last, now) {
  const alive = aliveSeconds(now.pull), lastAlive = aliveSeconds(last.pull)
  const dead = deadTime(now.pull), lastDead = deadTime(last.pull)
  const unmeasured = {code: row.code, result: 'not_measured'}
  const check = (measure, a, b, options) => ({code: row.code, measure, last: round(a, 2), now: round(b, 2), result: verdict(a, b, options)})
  const casts = ({key, name}) => {
    const cast = p => p.own.get(key)?.casts ?? (p.unlisted === 0 ? 0 : null)
    const a = cast(last), b = cast(now)
    if (a === null || b === null || !alive || !lastAlive) return {...unmeasured, ability: name}
    return {...check('casts per minute alive', a * 60 / lastAlive, b * 60 / alive, {floor: 0.3, higherIsBetter: true}), ability: name}
  }
  switch (row.code) {
    case 'died': {
      const at = row.atSeconds?.[0]
      const out = {...check('deaths', last.pull.deaths, now.pull.deaths ?? 0), lastDeathAtSeconds: row.atSeconds, lastKilledBy: row.killedBy}
      const nowAt = (now.pull.taken?.killedBy ?? []).map(k => k.at)
      if (nowAt.length) out.nowDeathAtSeconds = nowAt
      // A wipe that ended before that moment says nothing about it.
      if (!now.pull.deaths && !now.pull.success && !(now.pull.duration > at)) out.result = 'not_tested'
      return [out]
    }
    case 'pet_died':
      if (uncountedPetDeath(last.pull) || uncountedPetDeath(now.pull)) return [unmeasured]
      return [{...check('pet deaths', last.pull.petDeaths ?? 0, now.pull.petDeaths ?? 0),
        ...(!now.pull.petDeaths && !now.pull.success && now.pull.duration < last.pull.duration ? {result: 'not_tested'} : {})}]
    case 'lower_pet_damage':
      return [check('pet damage per second', last.petDamage / (lastAlive ?? last.pull.duration), now.petDamage / (alive ?? now.pull.duration), {higherIsBetter: true})]
    case 'low_mana': {
      if (!now.pull.mana?.pct?.length || !alive || !lastAlive) return [unmeasured]
      const share = (p, d, seconds) => manaUnder(p.pull, d, 20) * 100 / seconds
      const out = check('percent of time alive under 20% mana', share(last, lastDead, lastAlive), share(now, dead, alive), {floor: 5})
      const low = last.pull.mana.pct.findIndex(v => v !== null && v < 20) * last.pull.mana.bucketSeconds
      if (!out.now && alive <= low) out.result = 'not_tested'
      return [out]
    }
    case 'idle_time':
      if (!now.pull.casts || !alive || !lastAlive) return [unmeasured]
      return [check('percent of time alive idle', idleAlive(last.pull.casts, lastDead) * 100 / lastAlive, idleAlive(now.pull.casts, dead) * 100 / alive, {floor: 3})]
    case 'fewer_casts': case 'ability_not_used': return about.map(casts)
    case 'late_first_use': {
      const [{key, name}] = about, a = last.own.get(key)?.firstAt, b = now.own.get(key)?.firstAt
      return [{...(Number.isFinite(b) ? check('first use at second', a, b, {floor: 5}) : unmeasured), ability: name}]
    }
    case 'repeated_hits': {
      const rows = now.pull.taken?.abilities
      const hits = rows?.find(a => a.id === row.id)?.hits ?? (rows && rows.length < TAKEN_ROWS ? 0 : null)
      if (hits === null || !alive || !lastAlive) return [{...unmeasured, ability: row.ability}]
      const out = {...check('hits taken per minute alive', row.hits * 60 / lastAlive, hits * 60 / alive, {floor: 0.3}), ability: row.ability}
      // The boss may use it only later in the fight.
      if (!hits && !now.pull.success && alive < lastAlive) out.result = 'not_tested'
      return [out]
    }
    default: return [] // Tanking and playing without a pet are choices.
  }
}

const ANY_BUILD = ['died', 'repeated_hits']

function sinceLastPull(current, earlierPulls, analyse) {
  const usable = p => p.duration >= SHORT_PULL && !falseStart(p)
  if (!usable(current.now.pull)) return null
  const last = earlierPulls.find(usable)
  if (!last) return null
  const before = analyse(last)
  const build = current.compared.find(p => p.pull === last)?.build ?? 'not_comparable'
  const checks = before.rows.flatMap((row, i) => build === 'similar' || ANY_BUILD.includes(row.code)
    ? checkAgain(row, before.about[i], before.now, current.now) : [])
  const known = new Set(before.rows.map(row => row.code))
  const fresh = [...new Set(current.rows.map(row => row.code))].filter(code => !known.has(code))
  return {lastPullEndedAt: iso(last.eventTime), lastPullDurationSeconds: last.duration, ...present({lastPullSuccess: last.success}),
    ...(checks.length ? {checks} : {note: 'The last pull had no problem that can be checked again.'}),
    ...(build === 'similar' ? {} : {buildNote: 'The recorded build differs or cannot be compared, so only deaths and hits taken are checked.'}),
    ...(fresh.length ? {newInThisPull: fresh} : {})}
}

// dps in a review is both together. The parts show which of them changed.
const parts = p => {
  const alive = p.pull.deaths > 0 ? aliveSeconds(p.pull) : null
  return {ownDps: round(p.damage / p.pull.duration), petDps: round(p.petDamage / p.pull.duration),
    ...(alive ? {aliveSeconds: round(alive), ownDpsWhileAlive: round(p.damage / alive)} : p.pull.deaths > 0 ? {aliveSeconds: 'not measurable'} : {})}
}
const isRevive = a => a.id === REVIVE_PET || /^(revive pet|复活宠物)$/i.test(label(a.name))
/** A pet death the log did not count, shown by the revive. */
export const uncountedPetDeath = pull => !pull.petDeaths && pull.casts?.abilities?.some(a => a.casts && isRevive(a))
  ? 'Revive Pet was cast, so the pet had died. The log did not count the death, so its time is unknown.' : undefined

/** pulls: every recorded encounter of this character. named localizes an {id, name} row. */
export function reviewFight(fight, pulls, {job, familyOf, named, bossName}) {
  const family = a => isRevive(a) ? 'revive' : familyOf(a)
  const analyse = target => {
    const now = profile(target, family)
    const earlier = pulls.filter(p => p !== target && samePull(p, target) && p.eventTime < target.eventTime && p.duration > 0)
      .sort((a, b) => b.eventTime - a.eventTime)
    const compared = earlier.slice(0, COMPARED).map(p => {
      const row = profile(p, family)
      const differences = buildDifferences(now, row)
      const short = Math.min(p.duration, target.duration) < SHORT_PULL
      return {...row, differences, build: short || !now.own.size || !row.own.size ? 'not_comparable' : differences.length ? 'different' : 'similar'}
    })
    const similar = compared.filter(p => p.build === 'similar')
    const best = [...similar].sort((a, b) => b.dps - a.dps)[0]
    return {now, earlier, compared, similar, best,
      ...(falseStart(target) ? {rows: [], about: []} : personalFindings(now, compared, similar, best, {job, named}))}
  }
  const current = analyse(fight)
  const {now, earlier, compared, similar, best, rows, more} = current
  const since = sinceLastPull(current, earlier, analyse)
  const why = !compared.length ? 'No earlier pull of this boss at this difficulty is recorded in the last 14 days. Findings use this fight only.'
    : similar.length ? `Comparisons use ${count(similar.length, 'earlier pull')} with a similar recorded build.`
      : 'No earlier pull had a similar recorded build, so findings use this fight only. Comparing totals across these pulls would mislead.'
  const only = (differences, side, field) => {
    const names = differences.filter(d => d.recordedOnlyIn === side).slice(0, 3)
      .map(d => typeof d.what === 'string' ? d.what : named(d.what).name)
    return names.length ? {[field]: names} : {}
  }
  return {
    fight: present({encounter: bossName(fight), endedAt: iso(fight.eventTime), durationSeconds: fight.duration, success: fight.success,
      dps: round(now.dps), ...parts(now), petDamageSharePct: percent(now.petDamage, now.damage + now.petDamage)}),
    ...(since ? {sinceLastPull: since} : {}),
    findings: rows, ...(more ? {smallerFindingsOmitted: more} : {}),
    ...(rows.length ? {} : {noFindings: falseStart(fight) ? FALSE_START_NOTE : 'Nothing recorded in this fight crossed a reporting threshold.'}),
    ...(fight.casts ? {} : {limited: 'An older companion recorded this fight without casts, mana or damage taken.'}),
    compared: {basis: why, ...(best ? {bestPullEndedAt: iso(best.pull.eventTime)} : {}),
      ...(earlier.length > COMPARED ? {olderPullsNotCompared: earlier.length - COMPARED} : {}),
      pulls: compared.map(p => present({endedAt: iso(p.pull.eventTime), durationSeconds: p.pull.duration, success: p.pull.success,
        dps: round(p.dps), ...parts(p), build: p.build,
        ...only(p.differences, 'reviewed', 'onlyInReviewed'), ...only(p.differences, 'earlier', 'onlyInThisPull')}))},
    guide: REVIEW_GUIDE,
  }
}

const GROUP_GUIDE = 'Computed from the group’s combat log. damageSources lists creature abilities that hit at least two ' +
  'members, melee excluded: spread is raid_wide when at least 80% of members were hit and nobody took over twice the median, uneven when fewer ' +
  'than half were hit or one member took at least three times the median, otherwise mixed. ' +
  'sinceLastAttempt compares this pull with the attempt before it. Begin the answer with it. Its damage rows are [spellId, spell if gone, last, now, result] in hits per member per minute. ' +
  'attempts are recent pulls of this boss at this difficulty, oldest first. falseStart: likely a reset, not a wipe.'

const deathsOf = row => (row.raid.players ?? []).flatMap(player => (player.deaths ?? []).map(([id, at]) => ({id, at, player})))
  .filter(d => Number.isFinite(d.at)).sort((a, b) => a.at - b.at)

// Buckets that contain the first death belong to neither side.
function paceAround(pace, at, duration) {
  const width = pace?.bucketSeconds
  if (!(width > 0)) return {}
  const sides = {before: [0, 0], after: [0, 0]}
  pace.dps.forEach((dps, i) => {
    const from = i * width, to = Math.min(duration, from + width)
    const side = to <= at ? sides.before : from >= at ? sides.after : null
    if (side && to > from) { side[0] += dps * (to - from); side[1] += to - from }
  })
  return Object.fromEntries(Object.entries(sides).filter(([, [, seconds]]) => seconds > 0)
    .map(([k, [damage, seconds]]) => [k, {groupDps: Math.round(damage / seconds), seconds: round(seconds)}]))
}

function spreadOf(id, players) {
  const hits = players.map(p => (p.avoidable ?? []).find(([spell]) => spell === id)?.[1] ?? 0).sort((a, b) => a - b)
  const middle = hits.length / 2
  const median = Number.isInteger(middle) ? (hits[middle - 1] + hits[middle]) / 2 : hits[Math.floor(middle)]
  const max = hits.at(-1), members = hits.filter(Boolean).length
  return {membersHit: members, ofMembers: hits.length, hitsPerMember: {min: hits[0], median, max},
    spread: members >= hits.length * 0.8 && max <= median * 2 ? 'raid_wide'
      : members < hits.length / 2 || max >= median * 3 ? 'uneven' : 'mixed'}
}

/** rows: recorded group encounters. spellIn(row) resolves a spell ID in that row. nameOf(player) labels a member. */
// What the last attempt went wrong on, measured again. It names no member.
function sinceLastAttempt(row, last, {spellIn, cause}) {
  const before = deathsOf(last)[0], first = deathsOf(row)[0]
  const rate = (r, hits) => hits * 60 / r.duration / Math.max(1, r.raid.players.length)
  const sources = (last.raid.abilities ?? []).filter(([, , hits]) => hits >= 3).slice(0, 3).map(([id, , hits]) => {
    const now = (row.raid.abilities ?? []).find(([spell]) => spell === id)?.[2], a = rate(last, hits)
    // damageSources names every ability of this pull, so only one that is gone needs its name here.
    return now === undefined ? [id, cause(id, spellIn(last)), round(a, 2), null, 'not_recorded']
      : [id, null, round(a, 2), round(rate(row, now), 2), verdict(a, rate(row, now), {floor: 0.1})]
  })
  const tested = row.success || !before || row.duration > before.at
  return {lastEndedAt: iso(last.eventTime),
    ...(before || first ? {lastFirstDeathAtSeconds: before?.at ?? null, firstDeathAtSeconds: first?.at ?? null,
      firstDeathResult: !before ? 'worse' : !first ? tested ? 'improved' : 'not_tested' : verdict(before.at, first.at, {floor: 5, higherIsBetter: true})} : {}),
    ...(sources.length ? {damage: sources} : {})}
}

export function reviewGroup(row, rows, {spellIn, nameOf}) {
  const {raid, duration} = row
  const spell = spellIn(row)
  const deaths = deathsOf(row), first = deaths[0]
  const cause = (id, resolve) => id === null || id === undefined ? 'not recorded' : resolve(id) ?? `spell ${id}`
  const tally = entries => {
    const counts = new Map()
    for (const [id, n] of entries) counts.set(id, (counts.get(id) ?? 0) + n)
    return [...counts].sort((a, b) => b[1] - a[1])
  }
  const totals = raid.totals ?? {}
  const healing = totals.healing ?? 0, overheal = totals.overheal ?? 0
  const interrupts = raid.players.reduce((sum, p) => sum + (p.interrupts ?? 0), 0)
  const recent = rows.filter(r => samePull(r, row)).sort((a, b) => b.eventTime - a.eventTime)
  const usable = r => r.duration >= SHORT_PULL && !falseStart(r)
  const last = usable(row) && recent.find(r => r !== row && r.eventTime < row.eventTime && usable(r))
  const attempts = recent.slice(0, ATTEMPTS)
  if (!attempts.includes(row)) attempts[attempts.length - 1] = row
  const pulls = attempts.sort((a, b) => a.eventTime - b.eventTime).map(r => {
    const all = deathsOf(r)
    return present({endedAt: iso(r.eventTime), durationSeconds: r.duration, success: r.success, ...(falseStart(r) ? {falseStart: true} : {}), deaths: all.length,
      ...(all.length ? {firstDeathAtSeconds: all[0].at, firstDeathCause: cause(all[0].id, spellIn(r))} : {}), ...(r === row ? {reviewed: true} : {})})
  })
  const fatal = pulls.filter(p => p.firstDeathCause && p.firstDeathCause !== 'not recorded')
  const [[common, times] = []] = tally(fatal.map(p => [p.firstDeathCause, 1]))
  return {
    ...(falseStart(row) ? {falseStartNote: FALSE_START_NOTE} : {}),
    ...(last ? {sinceLastAttempt: sinceLastAttempt(row, last, {spellIn, cause})} : {}),
    ...(first ? {firstDeath: {atSeconds: first.at, member: nameOf(first.player), cause: cause(first.id, spell),
      secondsToEnd: round(Math.max(0, duration - first.at)), deathsAfter: deaths.length - 1,
      deathsAfterSharePct: percent(deaths.length - 1, deaths.length),
      deathsInNext30Seconds: deaths.filter((d, i) => i && d.at <= first.at + 30).length},
    aroundFirstDeath: paceAround(raid.pace, first.at, duration),
    deathCauses: tally(deaths.map(d => [cause(d.id, spell), 1])).slice(0, 5).map(([what, n]) => ({cause: what, deaths: n}))}
      : {noDeaths: 'No member death was recorded in this pull.'}),
    damageSources: falseStart(row) ? [] : (raid.abilities ?? []).filter(([, , hits]) => hits >= 3).map(([id, damage, hits]) =>
      ({spellId: id, spell: cause(id, spell), damage, hits, ...spreadOf(id, raid.players)})),
    interrupts: {total: interrupts, bySpell: tally(raid.players.flatMap(p => p.interrupted ?? [])).slice(0, 5)
      .map(([id, n]) => ({spellId: id, spell: cause(id, spell), interrupts: n})), note: 'Casts that nobody interrupted are not recorded.'},
    healing: {effective: healing, hps: round(healing / duration), overheal, overhealPct: percent(overheal, healing + overheal), absorbs: totals.absorbs ?? 0},
    attempts: pulls,
    ...(times > 1 ? {commonFirstDeathCause: {cause: common, attempts: times, ofAttemptsWithKnownCause: fatal.length}} : {}),
    notRecorded: 'Boss health, progress and phases are not recorded, so how close a wipe came to a kill is unknown.',
    guide: GROUP_GUIDE,
  }
}
