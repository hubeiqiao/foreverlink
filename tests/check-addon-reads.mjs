import {execFileSync} from 'node:child_process'
import {test} from 'node:test'

for (const [scenario, modes] of Object.entries({
  'pet-hidden': ['each'], // one hidden pet value costs its own field
  checked: ['compare'], // what the addon may call confirmed
  'fight-sessions': ['list'], // a boss fight that is not the meter's newest combat
  'aura-events': ['unit-event', 'absent', 'unit-fallback', 'throws'],
  'partial-auras': ['modern', 'legacy', 'hybrid'],
  'partial-owned': ['modern'],
  'owned-fallback': ['always', 'unread-first', 'complete', 'nil', 'error', 'hole', 'close', 'reopen', 'migration', 'logout'],
  'price-source': ['mixed', 'legacy', 'unknown', 'throws', 'secret', 'hidden-price', 'genuine'],
})) {
  for (const mode of modes) test(scenario + ' ' + mode, () => {
    execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', scenario, mode], {stdio: 'inherit'})
  })
}
