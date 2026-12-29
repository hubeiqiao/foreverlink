// Frozen paired means in gold per eight-day episode, except expired units.
// One seed is one bootstrap cluster across all markets, players and observation modes.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {engine, fixture} from './engine.mjs'
import {profiles, world} from './market.mjs'
import {modes} from './observations.mjs'

const rows = readFileSync(new URL('decision.csv', import.meta.url), 'utf8').trim().split('\n').slice(1)
const policies = ['HEAD', 'pre', 'V1', 'V2', 'V3']
const byGroup = new Map(), seeds = new Set()
for (const line of rows) {
  const [policy, seed, dimension, group, count, ...fields] = line.split(',')
  assert.equal(Number(count), {overall: 240, profile: 24, market: 40, mode: 60}[dimension])
  assert.ok(policies.includes(policy) && fields.length === 4 && fields.map(Number).every(Number.isFinite))
  if (!byGroup.has(group)) byGroup.set(group, new Map())
  const series = byGroup.get(group), key = policy + '/' + seed
  assert.ok(!series.has(key))
  series.set(key, fields.map(Number))
  seeds.add(seed)
}
assert.deepEqual([byGroup.size, seeds.size, rows.length], [21, 10, 1050])
const mean = a => a.reduce((n,x) => n+x,0) / a.length
const values = (group, policy, metric = 0) => [...seeds].map(seed => byGroup.get(group).get(policy + '/' + seed)[metric])
const avg = (...args) => mean(values(...args))
console.log('Mean profit', ...policies)
for (const group of byGroup.keys()) console.log(group, ...policies.map(p => avg(group,p).toFixed(3)))
let state = 7365
const draw = () => Math.floor(seeds.size * ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32))
const draws = Array.from({length: 10000}, () => [...seeds].map(draw))
function interval(group, policy) {
  const head = values(group,'HEAD')
  const paired = values(group,policy).map((x,i) => x - 0.9 * head[i])
  const dist = draws.map(sample => mean(sample.map(i => paired[i]))).sort((a,b) => a-b)
  return [dist[499],dist[9499]]
}

// Historical safety outcomes from the same 97513c3 checks run on each frozen variant.
// V1 = badf88f, V2 = 97513c3, V3 = independent arrivals per exposed unit.
const safety = new Map([['V1','properties.mjs:66'], ['V3','check-auction-decisions.mjs:215']])
const eligible = policies.slice(2).filter(p => {
  const failed = safety.has(p) ? [safety.get(p)] : []
  if (avg('all',p) <= Math.max(avg('all','HEAD'),avg('all','pre'))) failed.push('profit')
  for (const m of modes) if (avg(m,p,3) <= avg(m,'HEAD',3)) failed.push(m + ' stress')
  if (avg('churn',p) < avg('churn','HEAD') || avg('churn',p,2) > avg('churn','HEAD',2)) failed.push('churn')
  for (const [name] of profiles) {
    const [low, high] = interval(name,p)
    console.log(p, name, 'profit less 90% of HEAD, paired interval', low.toFixed(3), high.toFixed(3))
    if (high < 0) failed.push(name)
  }
  console.log(p, failed.length ? failed : 'eligible')
  return !failed.length
})
const best = Math.max(...eligible.map(p => avg('all',p)))
const near = eligible.filter(p => best < avg('all',p) * 1.03)
console.log('Selected', near.sort((a,b) => avg('newcomer',b) - avg('newcomer',a))[0] ?? 'none')

// Previously used diagnostic world. Distinguish demand stops from a rejected loss.
const read = await engine()
const first = world(profiles.find(([name]) => name === 'newcomer'), 'queue', 1409).rounds[0]
const {capitalPlan, makeList} = await read(fixture({...first, cash: 40000}))
const cheap = capitalPlan.rows.find(row => row.item === 500002)
// Six units at 2c vendor value pay floor(12 * 60%) = 7c for one day.
assert.deepEqual([cheap.limit, cheap.quantity, cheap.depositCopper, cheap.lossAtRiskCopper], ['demand', 6, 7, 637])
assert.match(makeList.rows.find(r => r[0] === 500003)[13], /loss_limit/)
assert.equal(capitalPlan.worstCaseLossCopper, 8232 + 637)
