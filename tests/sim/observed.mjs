// Frozen runs: 6a39a70, 4984c31 and badf88f. Copper except expired units.
// Resample paired seeds, keeping all their observations, markets and profiles together.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {modes} from './observations.mjs'

const lines = readFileSync(new URL('observed.csv', import.meta.url), 'utf8').trim().split('\n')
const keys = lines.shift().split(',')
const rows = lines.map(line => Object.fromEntries(line.split(',').map((x, i) => [keys[i], i < 4 ? x : Number(x)])))
const unique = key => [...new Set(rows.map(row => row[key]))]
const seeds = unique('seed'), profiles = unique('profile'), markets = unique('market')
assert.deepEqual([seeds.length, profiles.length, markets.length, unique('mode')], [10, 10, 6, modes])
assert.equal(rows.length, 2400)
assert.equal(new Set(rows.map(r => [r.seed, r.profile, r.market, r.mode].join('/'))).size, rows.length)
for (const r of rows) for (const key of keys.slice(4)) assert.ok(Number.isFinite(r[key]))
let state = 7365
const index = () => Math.floor(seeds.length * ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32))
const samples = Array.from({length: 10000}, () => seeds.map(index))
const mean = a => a.reduce((s, x) => s + x, 0) / a.length
const fmt = n => n.toFixed(2)
function interval(vector) {
  const draws = samples.map(draw => mean(draw.map(i => vector[i]))).sort((a,b) => a-b)
  return [draws[499], draws[9499]]
}
function stats(data, metric = 'profit') {
  const grouped = Map.groupBy(data, r => r.seed)
  const series = ['pre', 'head', 'candidate'].map(p => seeds.map(seed =>
    mean(grouped.get(seed).map(r => r[p + '_' + metric])) / (metric === 'expired' ? 1 : 10000)))
  const values = series.map(mean)
  const ref = values[0] >= values[1] ? 0 : 1
  const diff = (scale = 1) => series[2].map((x, i) => x - scale * series[ref][i])
  return {values, diff}
}
function show(name, data) {
  const {values, diff} = stats(data)
  console.log(name, ...values.map(fmt), fmt(mean(diff())), ...interval(diff()).map(fmt))
  return interval(diff(0.9))[1]
}
for (const mode of ['all', ...modes]) {
  const data = mode === 'all' ? rows : rows.filter(r => r.mode === mode)
  const failures = []
  show(mode, data)
  if (mode === 'all') for (const m of markets) show(m, data.filter(r => r.market === m))
  for (const profile of profiles) {
    const slice = data.filter(r => r.profile === profile)
    const upper = show(mode + '/' + profile, slice)
    if (upper < 0) {
      failures.push(profile)
      for (const key of ['tied', 'stress', 'expired']) console.log(profile, key, ...stats(slice,key).values.map(fmt))
    }
  }
  for (const [metric, ref, pass, churn] of [
    ['profit',0,(a,b) => a>=b], ['tied',0,(a,b) => a<b], ['stress',1,(a,b) => a>=b],
    ['profit',1,(a,b) => a>=b,true], ['expired',1,(a,b) => a<=b,true]
  ]) {
    const label = churn ? 'churn-' + metric : metric
    const {values} = stats(churn ? data.filter(r => r.market === 'churn') : data, metric)
    console.log(mode, label, ...values.map(fmt))
    if (!pass(values[2], values[ref])) failures.push(label)
  }
  console.log(mode, failures.length ? 'MISSED ' + failures.join(', ') : 'PASS')
}
