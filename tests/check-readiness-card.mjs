import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MAX_FILE_BYTES, parseLuaLiteral} from '../web/lua-literal.mjs'
import {buildReadiness, parseSave, readSave} from '../web/card-data.mjs'
import {cardView} from '../web/card-view.mjs'
import {raidProfiles, defaultRaid} from '../web/raid-profiles.mjs'
import {foreverRaids} from '../forever-content.mjs'

const literals = parseLuaLiteral(String.raw`
  --[=[ long comment: } ]=]
  Data = {["01"] = "string key", [1] = "number key",
    nested = {3, nil; -0.5e+2, +12, 0x2a, false, true,
      "say \"hi\"\n\t\\", '\195\169', [==[a long string]==], "\x41\z
        B\u{2605}"},
    ["__proto__"] = {literal = true},
    ["constructor"] = "safe"
  };
  Other = nil
`)
const data = literals.get('Data')
assert.equal(data.get('01'), 'string key')
assert.equal(data.get(1), 'number key')
assert.deepEqual([...data.get('nested').values()], [3, null, -50, 12, 42, false, true, 'say "hi"\n\t\\', 'é', 'a long string', 'AB★'])
assert.equal(data.get('__proto__').get('literal'), true)
assert.equal(data.get('constructor'), 'safe')
assert.equal(literals.get('Other'), null)
assert.throws(() => parseLuaLiteral('Data = {os.execute("hello")}'), /Lua literal/)
assert.throws(() => parseLuaLiteral('Data = {}\nwhile true do end'), /Expected '='/)
assert.throws(() => parseLuaLiteral('Data = ' + '{'.repeat(100) + '0' + '}'.repeat(100)), /nested too deeply/)
assert.throws(() => parseLuaLiteral('Data = {42'), /table separator/)
const large = 'synthetic '.repeat(330_000)
assert.equal(parseLuaLiteral('Data = {payload="' + large + '"}').get('Data').get('payload'), large)
await assert.rejects(readSave({size: MAX_FILE_BYTES + 1, text: () => assert.fail('read over cap')}), /16 MB/)
await assert.rejects(readSave(new File(['OtherAddonDB = {}'], 'ForeverLink.lua')), /Pick ForeverLink.lua from the account SavedVariables folder/)
await assert.rejects(readSave(new File(['ForeverLinkDB = {'], 'ForeverLink.lua')), /Could not read this save.*line 1/)
assert.deepEqual(parseSave('ForeverLinkCharDB = {auctionLots = {}}'), {kind: 'character'})

const sample = readFileSync(new URL('../web/sample/ForeverLink.lua', import.meta.url), 'utf8')
const saved = parseSave(sample)
const card = buildReadiness(saved)
assert.equal(card.raid.name, "Onyxia's Lair")
assert.equal(card.amulet, 'In bags')
assert.deepEqual([card.fire.current, card.fire.withOwned, card.fire.reachable], [0, 26, 41])
assert.deepEqual(card.fire.items.map(({name, kind, gain}) => [name, kind, gain]), [
  ['Drakefire Amulet', 'bags', 15], ['Ward of the Elements', 'bank', 7], ['Emberscale Cape', 'bank', 4],
])
assert.equal(card.fire.enchant.kind, 'enchant')
assert.equal(card.durability.lowestPercent, 40)
assert.equal(card.repair, 250)
assert.equal(card.ammo.count, 1200)
assert.equal(card.pet.happiness, 2)
assert.deepEqual(card.missingEnchants, ['Cloak'])
assert.equal(card.verdict, 'Almost ready (3 fixes)')
assert.ok(!JSON.stringify(cardView(card)).includes('SampleHunter'))
assert.match(cardView(card, {hideName: false}).identity, /SampleHunter/)
assert.match(cardView(card).identity, /Level 60 Night Elf Hunter/)
assert.match(cardView(card, {savedAt: saved.capturedAt * 1000, now: saved.capturedAt * 1000}).saved, /UTC · less than 1 hour ago/)

const duplicateStock = structuredClone(saved)
duplicateStock.bank.items.push([12905, 1], [12065, 8], [16309, 1])
const best = buildReadiness(duplicateStock).fire
assert.equal(best.withOwned, 42)
assert.equal(best.reachable, 57)
assert.deepEqual(best.items.map(({id}) => id), [16309, 12065, 12905])
const belowReq = structuredClone(duplicateStock)
belowReq.character.level = 52
assert.equal(buildReadiness(belowReq).fire.reachable, 41, 'level-gated cloak excluded')
assert.equal(buildReadiness(belowReq).verdict, 'Not ready')

const replacement = structuredClone(duplicateStock)
replacement.stats.resistances.fire = 19
replacement.equip.items = [[15, 11311, {enchant: 2619}]]
const swap = buildReadiness(replacement).fire
assert.equal(swap.items.find(row => row.id === 12905).gain, 1)
assert.equal(swap.reachable, 57, 'replaces the old cloak and applies the enchant once')
const alreadyApplied = structuredClone(replacement)
alreadyApplied.bank.items = [[12065, 1]]
assert.equal(buildReadiness(alreadyApplied).fire.enchant, null, 'equipped enchant is already in the captured baseline')

const sameCloak = buildReadiness({...saved, equip: {items: [[15, 11311, {}]]}})
assert.ok(!sameCloak.fire.items.some(row => row.id === 11311), 'same equipped cloak does not add its base again')
assert.equal(sameCloak.fire.reachable, 37)

const liveAlt = sample.replace(/("bank"\][\s\S]*?\["owner"\] = ")SampleHunter-/, '$1FixtureAlt-')
assert.equal(parseSave(liveAlt).bank, null, 'old bank capture from another character ignored')
const noBank = buildReadiness({...saved, bank: null, bags: {items: []}})
assert.equal(noBank.amulet, 'Not observed')
assert.ok(noBank.fire.partial)
assert.equal(noBank.verdict, 'Not ready')
assert.equal(buildReadiness({...saved, bank: {items: []}, bags: {items: []}}).amulet, 'Missing')
assert.equal(buildReadiness({...saved, bank: {items: [[16309, 1]]}, bags: {items: []}}).amulet, 'In bank')
assert.equal(buildReadiness({...saved, equip: {items: [[2, 16309, {}]]}, bags: {items: []}}).amulet, 'Equipped')
assert.equal(buildReadiness({...saved, pet: null, equip: null, repair: null, stats: null}).fire.reachable, null)
assert.equal(buildReadiness({...saved, equip: {items: [[15, 1, {enchantUnknown: true}]]}}).missingEnchants, null)
const unknownCloak = buildReadiness({...saved, stats: {resistances: {fire: 10}}, equip: {items: [[15, 1, {enchantUnknown: true}]]}})
assert.ok(unknownCloak.fire.partial)
assert.ok(!unknownCloak.fire.items.some(row => row.id === 11311))

const expectedRaids = foreverRaids.map(({name, level, attunement, gates}) => ({
  name, level,
  attunement: {status: attunement.status, ...(attunement.item ? {item: attunement.item, item_name: attunement.item_name} : {})},
  ...(gates ? {gates: gates.map(({source, ...gate}) => gate)} : {}),
}))
assert.deepEqual(raidProfiles, expectedRaids)
assert.equal(defaultRaid.attunement.item, 16309)
const barrow = buildReadiness(saved, raidProfiles.find(raid => raid.name === 'Barrow Deeps'))
assert.equal(barrow.amulet, null)
assert.equal(barrow.gate.item, 'Broach of the Wardens')
assert.match(cardView(barrow).checks.at(-1)[1], /threshold unconfirmed/)
console.log('readiness card checks passed')
