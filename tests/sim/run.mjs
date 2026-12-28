// Synthetic replay. Select an observation mode or draw once per episode.
import {profiles, world, play} from './market.mjs'
import {draw, modes} from './observations.mjs'
import {sum, gold} from './engine.mjs'

const started = performance.now()
const forced = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7)
if (forced && !modes.includes(forced)) throw Error('Unknown observation mode')
const fresh = process.argv.includes('--fresh')
const heldOut = fresh || process.argv.includes('--held-out')
const models = ['queue', 'bursts', 'churn', ...(heldOut ? ['substitution', 'crash'] : []), ...(fresh ? ['raid'] : [])]
const seeds = fresh ? [811, 853, 907, 953, 1009, 1063, 1123, 1181, 1237, 1301] :
  heldOut ? [347, 389, 431, 463, 509, 557, 601, 647, 683, 727] : [41, 93, 197, 227, 311]
const policies = ['current', 'rate', 'one', 'oracle', 'stock']
export const all = []
for (const p of profiles) for (const model of models) for (const seed of seeds) {
  const w = world(p, model, seed), scores = {}
  const mode = forced ?? modes[Math.floor(draw(seed, profiles.indexOf(p), models.indexOf(model) << 8) * modes.length)]
  for (const policy of policies) scores[policy] = await play(w, policy, mode)
  all.push({name: w.name, model, mode, seed, scores})
}
console.log('Mean profit g / tied g / expired units / stress g', ...policies)
const mean = (rows, fn) => sum(rows, fn) / rows.length
for (const key of ['all', ...models, ...profiles.map(p => p[0]), ...new Set(all.map(r => r.mode))]) {
  const group = all.filter(r => key === 'all' || [r.name, r.model, r.mode].includes(key))
  const avg = (p, field = 'profit') => mean(group, r => r.scores[p][field])
  console.log(key, ...policies.map(p => [gold(avg(p)), gold(avg(p, 'tied')), +avg(p, 'returns').toFixed(2), gold(avg(p, 'stress'))].join('/')),
    'regret vs oracle/rate/one', ...['oracle', 'rate', 'one'].map(b => gold(avg(b) - avg('current'))))
}
console.log('elapsed seconds', ((performance.now() - started) / 1000).toFixed(2))
