import { DurableObject } from 'cloudflare:workers'

// Previous companions sent both documents together on /live.
function takeMarket(state) {
  const scans = Object.create(null)
  for (const [id, c] of Object.entries(state.characters)) {
    const sections = c?.sections
    if (!sections) continue
    for (const key of ['ahScan', 'ahScanNeutral']) {
      if (!Object.hasOwn(sections, key)) continue
      const matching = scans[id] ??= {}
      matching[key] = sections[key]
      delete sections[key]
    }
  }
  const {priceHistory} = state
  delete state.priceHistory
  return priceHistory !== undefined || Object.keys(scans).length
    ? {version: 1, scans, priceHistory: priceHistory ?? {}} : null
}

// One strongly consistent copy of the live state. Workers KV can lag up to 60 s between
// locations and allows 1,000 writes a day on the Free plan, so live state lives here.
export class LiveState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS live (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
  }
  put(doc, market = false) {
    const { sql } = this.ctx.storage
    this.ctx.storage.transactionSync(() => {
      if (market) {
        this.putMarket(doc)
        return
      }
      const embedded = takeMarket(doc)
      if (embedded) this.putMarket(embedded)
      if (sql.exec("SELECT 1 FROM live WHERE k = '000000'").toArray().length) {
        // Move pre-split rows before the first small state replaces them.
        if (!embedded && !this.read('m*')) {
          const legacy = takeMarket(JSON.parse(this.read('[0-9]*')))
          if (legacy) this.putMarket(legacy)
        }
        sql.exec("DELETE FROM live WHERE k GLOB '[0-9]*'")
      }
      this.replace('s', JSON.stringify(doc))
    })
  }

  putMarket(doc) {
    const json = JSON.stringify(doc)
    if (this.read('m*') !== json) this.replace('m', json)
  }

  replace(prefix, json) {
    const { sql } = this.ctx.storage
    sql.exec('DELETE FROM live WHERE k GLOB ?', prefix + '*')
    // 32K UTF-16 code units fit under 128 KiB even in UTF-8. Keep surrogate pairs together.
    for (let start = 0, part = 0; start < json.length; part++) {
      let end = Math.min(start + 32768, json.length)
      const code = json.charCodeAt(end - 1)
      if (end < json.length && code >= 0xd800 && code <= 0xdbff) end--
      sql.exec('INSERT INTO live (k, v) VALUES (?, ?)', prefix + String(part).padStart(6, '0'), json.slice(start, end))
      start = end
    }
  }

  read(pattern) {
    const rows = this.ctx.storage.sql.exec('SELECT v FROM live WHERE k GLOB ? ORDER BY k', pattern).toArray()
    return rows.length ? rows.map(row => row.v).join('') : null
  }

  get(includeMarket = true) {
    const state = this.read('s*')
    const json = state ?? this.read('[0-9]*')
    if (!json) return null
    const doc = JSON.parse(json)
    const market = includeMarket ? this.read('m*') : null
    if (market) {
      if (!state) takeMarket(doc)
      const {scans, priceHistory} = JSON.parse(market)
      for (const [id, sections] of Object.entries(scans)) {
        if (Object.hasOwn(doc.characters, id)) {
          const c = doc.characters[id]
          if (c) c.sections = {...c.sections, ...sections}
        }
      }
      doc.priceHistory = priceHistory
    }
    return doc
  }
}
