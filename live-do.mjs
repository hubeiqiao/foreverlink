import { DurableObject } from 'cloudflare:workers'

// One strongly consistent copy of the live state. Workers KV can lag up to 60 s between
// locations and allows 1,000 writes a day on the Free plan, so live state lives here.
export class LiveState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS live (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
  }
  put(json) {
    this.ctx.storage.sql.exec('INSERT INTO live (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'latest', json)
  }
  get() {
    const row = this.ctx.storage.sql.exec('SELECT v FROM live WHERE k = ?', 'latest').toArray()[0]
    return row ? row.v : null
  }
}
