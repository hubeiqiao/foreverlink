// Only callers that have authenticated a single owner can register a record.
// Never enumerate arbitrary keys in a legacy multi-character document.
export function describeCharacter(snapshot, live) {
  const saved = snapshot?.characters?.[0]
  const id = saved?.id ?? live?.currentCharacter
  if (!id) return null
  const character = live?.characters?.[id]
  const player = character?.sections?.player?.data
  const generation = snapshot?.generation ?? 0
  const savedAt = Object.values(snapshot?.savedUTC ?? {}).reduce((latest, time) =>
    Math.max(latest, Date.parse(time) || 0), Math.max(Date.parse(saved?.cashAt) || 0, Date.parse(saved?.levelAt) || 0))
    || (generation < 1e11 ? generation * 1000 : generation)
  const liveAt = character ? Math.max(live.updatedAt || live.heartbeat?.at || 0,
    ...Object.values(character.sections ?? {}).map(s => s.eventTime || s.lineTime || 0),
    ...Object.values(character.recipes ?? {}).map(r => r.eventTime || 0)) * 1000 : 0
  const time = Math.max(savedAt, liveAt)
  return {id, job: player?.class ?? saved?.job ?? null, source: character && liveAt >= savedAt ? 'live' : 'snapshot',
    as_of: time > 0 && time < 1e14 ? new Date(time).toISOString() : null}
}

export function characterObservation(record, current, now) {
  const at = Date.parse(record.as_of) / 1000
  return {...record, current: record.id === current, ageSeconds: at <= now ? Math.round(now - at) : null}
}

// Market uploads are independently acknowledged and may arrive before /live.
export function withMarketCapture(live, market, owner) {
  if (!owner || !market) return live
  const sections = Object.hasOwn(market.scans ?? {}, owner) ? market.scans[owner] : null
  if (!sections && !Object.hasOwn(market.priceHistory ?? {}, owner)) return live
  const character = live?.characters?.[owner]
  return {...live, currentCharacter: owner,
    characters: {[owner]: {...character, sections: {...character?.sections, ...sections}}},
    priceHistory: market.priceHistory, historyCoverage: market.historyCoverage}
}
