import { DurableObject } from 'cloudflare:workers'

// One strongly consistent copy of the live state. Workers KV can lag up to 60 s between
// locations and allows 1,000 writes a day on the Free plan, so live state lives here.
export class LiveState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS live (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
  }
  put(json) {
    const { sql } = this.ctx.storage
    this.ctx.storage.transactionSync(() => {
      sql.exec('DELETE FROM live')
      // 32K UTF-16 code units fit under 128 KiB even in UTF-8. Keep surrogate pairs together.
      for (let start = 0, part = 0; start < json.length; part++) {
        let end = Math.min(start + 32768, json.length)
        const code = json.charCodeAt(end - 1)
        if (end < json.length && code >= 0xd800 && code <= 0xdbff) end--
        sql.exec('INSERT INTO live (k, v) VALUES (?, ?)', String(part).padStart(6, '0'), json.slice(start, end))
        start = end
      }
    })
  }
  get() {
    const rows = this.ctx.storage.sql.exec('SELECT v FROM live ORDER BY k').toArray()
    return rows.length ? rows.map(row => row.v).join('') : null
  }
}
