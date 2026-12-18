import assert from 'node:assert/strict'
import {expandProvenance} from '../server/evidence.mjs'

// Responses name each source once in sourceTable and let rows inherit src and as_of from the
// enclosing object. Tests assert on the resolved stamp of every object.
export function expandResult(result) {
  if (!result?.structuredContent?.sourceTable) return result
  const {card, ...data} = result.structuredContent
  const structuredContent = {...expandProvenance(data), ...(card ? {card} : {})}
  const content = result.content?.map((row, i) => i === 0 && row.type === 'text'
    ? {...row, text: JSON.stringify(expandProvenance(JSON.parse(row.text)))} : row)
  // Size checks serialize the result: keep measuring the compact response actually sent.
  return Object.defineProperty({...result, structuredContent, content}, 'toJSON', {value: () => result})
}

export const expanded = call => (...args) => {
  const result = call(...args)
  return typeof result?.then === 'function' ? result.then(expandResult) : expandResult(result)
}

// Value maps such as weapon stats or flight nodes carry no stamp of their own. Compare them without the inherited one.
export const bare = ({src, as_of, ...rest}) => rest

// Every value in a response traces to a named source and a capture time: through its own object,
// an enclosing one, or sourceTable. A null capture time carries a reason on the object or above it.
export function assertTraceable(data, route) {
  const {card, sourceTable, provenance, ...rest} = data
  if (sourceTable) assert.equal(typeof provenance, 'string', route)
  const name = src => sourceTable ? sourceTable[src] : src
  const walk = (v, stamp, path) => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, stamp, path + '[' + i + ']'))
    if (v && typeof v === 'object') {
      const own = {...stamp}
      if (Object.hasOwn(v, 'src')) {
        assert.equal(typeof name(v.src), 'string', `${route}${path}.src ${v.src} is not in sourceTable`)
        own.src = name(v.src)
      }
      if (Object.hasOwn(v, 'as_of')) own.as_of = v.as_of
      if (typeof v.why === 'string') own.why = v.why
      if (Object.hasOwn(v, 'as_of') && v.as_of !== null) delete own.why
      for (const [k, x] of Object.entries(v)) if (!['src', 'as_of', 'why'].includes(k)) walk(x, own, path + '.' + k)
      return
    }
    assert.ok(stamp.src, `${route}${path} has no source`)
    assert.ok(stamp.as_of !== undefined, `${route}${path} has no capture time`)
    if (stamp.as_of === null) assert.ok(stamp.why, `${route}${path} has a null capture time without a reason`)
  }
  walk(rest, {}, '')
  if (sourceTable) {
    const used = new Set(JSON.stringify(rest).match(/"src":"s\d+"/g)?.map(row => row.slice(7, -1)))
    assert.deepEqual([...used].sort(), Object.keys(sourceTable).sort(), route + ' every sourceTable entry is used')
  }
}

// Every src is a key of sourceTable when the response has one, and never a bare key when it does not.
export function assertSourceKeys(result) {
  for (const data of [result.structuredContent, JSON.parse(result.content[0].text)]) {
    const keys = new Set(Object.keys(data?.sourceTable ?? {}))
    const walk = v => {
      if (Array.isArray(v)) return v.forEach(walk)
      if (!v || typeof v !== 'object') return
      for (const [k, x] of Object.entries(v)) {
        if (k === 'sourceTable') continue
        if (k === 'src' && typeof x === 'string') {
          if (data?.sourceTable) assert.ok(keys.has(x), `src ${x} is not in sourceTable`)
          else assert.doesNotMatch(x, /^s\d+$/, `src ${x} looks like a table key but the response has no sourceTable`)
        } else walk(x)
      }
    }
    walk(data)
  }
}
