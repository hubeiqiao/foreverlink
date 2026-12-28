// Paired seed bootstrap. All days, houses and player profiles drawn from one world stay together.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const lines = readFileSync(new URL('paired.csv', import.meta.url), 'utf8').trim().split('\n')
const keys = lines.shift().split(',')
const rows = lines.map(line => Object.fromEntries(line.split(',').map((x, i) => [keys[i], i ? Number(x) : x])))
// Leave the frozen phase-three evidence intact. Replay against its baselines in memory only.
const replay = process.argv.includes('--fresh')
if (replay) {
  // These historical baselines had complete timing evidence. Other modes have their own paired panel.
  if (!process.argv.includes('--mode=perfect')) {
    assert.ok(!process.argv.some(arg => arg.startsWith('--mode=')), 'Use observed.mjs for other modes')
    process.argv.push('--mode=perfect')
  }
  const {all} = await import('./run.mjs')
  for (const row of rows) {
    const group = all.filter(r => r.seed === row.seed &&
      (row.group === 'all' || row.group === r.model || row.group === 'profile/' + r.name))
    assert.equal(group.length, row.group === 'all' ? 60 : row.group.startsWith('profile/') ? 6 : 10)
    for (const key of ['profit', 'stress', 'tied', 'expired']) {
      const field = key === 'expired' ? 'returns' : key
      const units = key === 'expired' ? 1 : 10000
      row['B_' + key] = group.reduce((sum, r) => sum + r.scores.current[field], 0) / group.length / units
    }
  }
}
const policies = ['pre', 'head', 'phase2', 'A', 'B']
const mean = data => data.reduce((sum, x) => sum + x, 0) / data.length
const fmt = n => n.toFixed(2)
let state = 7365
const index = () => Math.floor(10 * ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32))
const samples = Array.from({length: 10000}, () => Array.from({length: 10}, index))
function paired(vector) {
  const d = samples.map(draw => mean(draw.map(i => vector[i]))).sort((a, b) => a - b)
  return [mean(vector), d[499], d[9499]]
}
function summary(group, metric = 'profit', reference) {
  const data = rows.filter(r => r.group === group)
  assert.equal(new Set(data.map(r => r.seed)).size, 10)
  const value = policy => data.map(r => r[policy + '_' + metric])
  const averages = policies.map(p => mean(value(p)))
  const ref = reference ?? (averages[0] >= averages[1] ? 'pre' : 'head')
  const delta = (p, tolerance = 0) => paired(value(p).map((x, i) => {
    const base = value(ref)[i]
    return x - base + tolerance * base
  }))
  const prints = p => {
    const [d, l, h] = delta(p)
    return fmt(d) + ' [' + fmt(l) + ', ' + fmt(h) + ']'
  }
  console.log([group + ' ' + metric, ...averages.map(fmt), ref, prints('A'), prints('B')].join(' | '))
  return {averages, delta}
}
const label = replay ? 'replay' : 'B'
console.log(`Group | pre | HEAD | phase 2 | A | ${label} | reference | A delta (90%) | ${label} delta (90%)`)
const groups = [...new Set(rows.map(r => r.group))]
assert.equal(groups.length, 17)
for (const group of groups) {
  const {averages, delta} = summary(group)
  if (group === 'all') assert.ok(averages[4] >= averages[0])
  if (group === 'churn') assert.ok(averages[4] >= averages[1])
  if (group.startsWith('profile/')) assert.ok(delta('B', 0.1)[2] >= 0, group)
}
for (const [group, metric, ref] of [['all', 'tied', 'pre'], ['all', 'stress', 'head'], ['churn', 'expired', 'head'],
  ['churn', 'profit', 'head'],
  ['all', 'expired', 'head'], ['profile/slow', 'tied', 'pre'], ['profile/slow', 'stress', 'pre'],
  ['profile/rich', 'tied', 'pre'], ['profile/newcomer', 'tied', 'head']]) {
  const {delta} = summary(group, metric, ref)
  if (group === 'all' && metric === 'stress') assert.ok(delta('B')[0] >= 0)
  if (group === 'all' && metric === 'tied') assert.ok(delta('B')[0] < 0)
  if (group === 'churn' && metric === 'expired') assert.ok(delta('B')[0] <= 0)
}
