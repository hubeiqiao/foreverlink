import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import worker from '../server/worker.mjs'
import {identityLabel, identityWarning, observeChanges, observeIdentity} from '../server/character-records.mjs'

const id = 'deadbeef-01020304'
const now = 1796402000
function state(saved, player, extra) {
  return assembleState({savedUTC: {}, markets: {}, characters: [{id, name: 'Deadbeef', ...saved}]},
    {currentCharacter: id, heartbeat: {at: now, gameRunning: true}, characters: {[id]: {sections: {
      player: {data: {name: 'Deadbeef', ...player}, source: 'general.log', eventTime: now},
    }}}}, null, extra)
}
const read = (input, name, args = {}) => callTool(name, args, input, now).structuredContent

test('main qualified selectors still work for a unique observed name', async () => {
  const env = {READ_TOKEN: 'r'.repeat(32), DATA: {get: key => key === 'latest' ? {
    savedUTC: {}, markets: {}, characters: [{id, name: 'Hunterx', job: 'HUNTER'}]} : null}}
  for (const requested of [undefined, id, id.toUpperCase(), 'Hunterx', ' HUNTERX ', 'Hunterx-Dawnbringer',
    'Hunterx Dawnbringer', 'Hunterx - Dawnbringer', 'Hunterx Willow', 'Hunterx-Willow', 'Hunterx_Realm']) {
    const req = new Request('https://fixture.invalid/mcp', {method: 'POST', headers: {Authorization: 'Bearer ' + env.READ_TOKEN},
      body: JSON.stringify({id: 1, method: 'tools/call', params: {name: 'character', arguments: {view: 'detail', id: requested}}})})
    const reply = await (await worker.fetch(req, env)).json()
    if (requested === 'Hunterx_Realm') assert.equal(reply.error.code, -32602)
    else assert.equal(reply.result?.structuredContent.id, id, String(requested))
  }
})

test('qualified aliases cannot select an unrelated or ambiguous registered record', () => {
  assert.throws(() => read(state({}, {}), 'character', {id: 'deadbeef-ffffffff'}), /Unknown character id/)
  for (const other of ['Deadbeef', 'Deadbeef Other']) {
    const input = state({}, {}, {otherNames: [other]})
    for (const requested of ['Deadbeef', 'Deadbeef-Other', 'Deadbeef Other', 'Deadbeef - Other']) {
      assert.throws(() => read(input, 'character', {id: requested}), /Unknown character id.*overview or status/)
    }
    assert.equal(read(input, 'character', {id}).id, id)
    assert.equal(read(input, 'character').id, id)
  }
  assert.equal(read(state({}, {}, {otherNames: ['Another']}), 'character', {id: 'Deadbeef Other'}).id, id)
  const full = state({}, {name: 'Deadbeef Willow'}, {otherNames: ['Deadbeef Other']})
  assert.equal(read(full, 'character', {id: 'Deadbeef-Willow'}).id, id)
  assert.throws(() => read(full, 'character', {id: 'Deadbeef Other'}), /Unknown character/)
})

test('ordinary overview and status keep the original roster note', () => {
  for (const name of ['summary', 'live_status']) {
    const out = read(state({job: 'HUNTER'}, {class: 'Hunter'}), name)
    assert.equal(out.knownCharactersNote, 'One record per character this account has uploaded since it connected; a character appears after it logs in with ForeverLink enabled. Each id belongs to one name and realm, and job is its newest captured class. Pass id to read that character.')
    assert.equal(out.identityConflict, undefined)
  }
})

test('localized class names resolve to file tokens across client locales', () => {
  const tokens = 'WARRIOR PALADIN HUNTER ROGUE PRIEST SHAMAN MAGE WARLOCK DRUID'.split(' ')
  for (const names of [
    'Krieger Paladin Jäger Schurke Priester Schamane Magier Hexenmeister Druide',
    'Guerrier Paladin Chasseur Voleur Prêtre Chaman Mage Démoniste Druide',
    'Guerrero Paladín Cazador Pícaro Sacerdote Chamán Mago Brujo Druida',
    'Воин Паладин Охотник Разбойник Жрец Шаман Маг Чернокнижник Друид',
    '战士 圣骑士 猎人 潜行者 牧师 萨满祭司 法师 术士 德鲁伊',
    '戰士 聖騎士 獵人 盜賊 牧師 薩滿 法師 術士 德魯伊',
    '전사 성기사 사냥꾼 도적 사제 주술사 마법사 흑마법사 드루이드',
    'Guerreiro Paladino Caçador Ladino Sacerdote Xamã Mago Bruxo Druida',
    'Guerriero Paladino Cacciatore Ladro Sacerdote Sciamano Mago Stregone Druido',
  ]) {
    for (const [i, job] of names.split(' ').entries()) {
      const identity = observeIdentity(null, {job})
      assert.equal(identity.job, tokens[i].toLowerCase(), job)
      assert.equal(identityWarning(observeIdentity(identity, {class: tokens[i]})), undefined, job)
    }
  }
  assert.match(identityWarning(observeIdentity(null, {job: 'Jäger'}, {class: 'Guerrier'})), /Verify bank/)
  for (const [token, names] of [
    ['hunter', ['Ja\u0308gerin', 'Chasseuse', 'Chasseresse', 'Охотница', 'Caçadora']],
    ['deathknight', ['Death Knight', '死亡骑士', 'Рыцарь смерти', 'Chevalier de la mort']],
    ['monk', ['Mönch', '武僧', 'Monje', '수도사']],
    ['demonhunter', ['Demon Hunter', 'Dämonenjäger', '惡魔獵人', 'Cacciatore di Demoni']],
    ['evoker', ['Rufer', 'Conjurante', '喚能師', 'Пробудитель']],
  ]) {
    for (const job of names) assert.equal(observeIdentity(null, {job}).job, token, job)
  }
})

test('unidentified classes never create or replace evidence, including old stored labels', () => {
  for (const job of ['未知', 'Unknown', 'Inconnu', '???', 'Unlisted', 'hunterish', 3, null, '']) {
    assert.deepEqual(observeIdentity({job: 'hunter'}, {job}), {job: 'hunter'})
    assert.deepEqual(observeIdentity({job}, {class: 'HUNTER'}), {job: 'hunter'})
  }
  assert.deepEqual(observeIdentity({job: 'jäger'}, {class: 'HUNTER'}), {job: 'hunter'})
  const unidentified = {job: '未知', jobUntil: Date.now() + 86400_000}
  assert.equal(identityWarning(unidentified), undefined)
  assert.equal(identityWarning(observeIdentity(unidentified, {class: 'HUNTER'})), undefined)
})

test('localized races compare by the same identities as client file tokens', t => {
  t.mock.timers.enable({apis: ['Date'], now: now * 1000})
  const races = ['Human', 'Orc', 'Dwarf', 'NightElf', 'Scourge', 'Tauren', 'Gnome', 'Troll']
  for (const names of [
    'Human|Orc|Dwarf|Night Elf|Undead|Tauren|Gnome|Troll',
    'Mensch|Orc|Zwerg|Nachtelf|Untoter|Taure|Gnom|Troll',
    'Humain|Orc|Nain|Elfe de la nuit|Mort-vivant|Tauren|Gnome|Troll',
    'Humano|Orco|Enano|Elfo de la noche|No-muerto|Tauren|Gnomo|Trol',
    'Человек|Орк|Дворф|Ночной эльф|Нежить|Таурен|Гном|Тролль',
    '人类|兽人|矮人|暗夜精灵|亡灵|牛头人|侏儒|巨魔',
    '人類|獸人|矮人|夜精靈|不死族|牛頭人|地精|食人妖',
    '인간|오크|드워프|나이트 엘프|언데드|타우렌|노움|트롤',
    'Humano|Orc|Anão|Elfo Noturno|Morto-vivo|Tauren|Gnomo|Troll',
    'Umano|Orco|Nano|Elfo della Notte|Non Morto|Tauren|Gnomo|Troll',
  ]) {
    for (const [i, race] of names.split('|').entries()) {
      const input = state({race}, {race: races[i]})
      assert.equal(read(input, 'live_status').identityConflict, undefined, race)
      assert.equal(observeIdentity(null, {race}).race, i === 4 ? 'undead' : races[i].toLowerCase(), race)
    }
  }
  for (const race of ['Nachtelf', 'Elfe de la nuit', '暗夜精灵', 'Night-Elf', 'night_elf']) {
    assert.equal(identityLabel(race), 'nightelf')
  }
  const changed = observeIdentity(null, {race: 'Nachtelfe'}, {race: 'Naine'})
  assert.match(identityWarning(changed), /race change/)
  assert.equal(read(state({race: 'Nachtelf'}, {race: 'Elfe de la nuit'}, {identity: changed}), 'summary').identityConflict, undefined)
})

test('unidentified races cannot create, replace or corroborate race observations', () => {
  const known = {race: 'nightelf'}
  const warning = observeIdentity(known, {race: 'Dwarf'})
  for (const race of ['N/A', '???', '未知', 'unknown', '', '  ', 'unlisted', 'Trollish', null, 4]) {
    assert.equal(identityLabel(race), undefined)
    assert.deepEqual(observeIdentity(known, {race}), known, String(race))
    assert.deepEqual(observeIdentity({race}, known), known)
    assert.deepEqual(observeChanges(warning, null, null, {race}, {race}), warning)
    const stale = {race, raceUntil: Date.now() + 86400_000}
    assert.equal(identityWarning(stale), undefined)
    assert.deepEqual(observeIdentity(stale, known), known)
  }
})

test('matching current save and player clear only the race warning in either capture order', () => {
  const snapshot = {characters: [{race: 'NightElf'}]}
  const player = {data: {race: 'Night Elf'}}
  const dwarf = {race: 'Dwarf'}
  for (const liveFirst of [true, false]) {
    const changed = observeChanges(null, snapshot, player, liveFirst ? undefined : dwarf, liveFirst ? dwarf : undefined)
    assert.match(identityWarning(changed), /race change/)
    const settled = observeChanges(changed, liveFirst ? snapshot : {characters: [dwarf]},
      liveFirst ? {data: dwarf} : player, liveFirst ? dwarf : undefined, liveFirst ? undefined : dwarf)
    assert.equal(settled.raceUntil, undefined)
    assert.equal(identityWarning(observeChanges(changed, null, {data: dwarf}, undefined, dwarf)), identityWarning(changed))
    for (const name of ['summary', 'live_status']) {
      const out = read(state(dwarf, {race: '矮人'}, {identity: changed}), name)
      assert.equal(out.identityConflict, undefined)
      assert.equal(out.knownCharacters[0].identityConflict, undefined)
      assert.doesNotMatch(out.knownCharactersNote, /keeps one record/)
    }
    const both = observeIdentity(changed, {job: 'MAGE'}, {class: 'HUNTER'})
    assert.match(read(state(dwarf, dwarf, {identity: both}), 'summary').identityConflict, /Verify bank/)
  }
})

test('conflicts add only a warning to overview and status, without changing feed diagnostics', t => {
  t.mock.timers.enable({apis: ['Date'], now: now * 1000})
  const saved = {job: 'HUNTER', race: 'NightElf'}
  for (const player of [{class: 'Priest'}, {race: 'Dwarf'}]) {
    const input = state(saved, player)
    for (const name of ['summary', 'live_status']) {
      const result = callTool(name, {}, input, now)
      const out = result.structuredContent
      assert.match(out.identityConflict, /same first name/i)
      if (player.class) assert.match(out.identityConflict, /Verify bank/)
      else {
        assert.match(out.identityConflict, /race/i)
        assert.doesNotMatch(out.identityConflict, /only one|disable/i)
      }
      assert.equal(JSON.parse(result.content[0].text).identityConflict, out.identityConflict)
      assert.match(out.knownCharactersNote, /keeps one record for characters that share a first name/)
      assert.deepEqual(out.knownCharacters.map(row => row.id), [id])
      assert.equal(out.knownCharacters[0].identityConflict, out.identityConflict)
      if (name === 'live_status') assert.equal(out.feed.status, 'live')
    }
    for (const name of ['whoami', 'character', 'talents']) {
      assert.doesNotMatch(JSON.stringify(read(input, name)), /identityConflict/)
    }
  }
  for (const player of [{class: 'Hunter', race: 'Night Elf'}, {class: '猎人', race: '暗夜精灵'}, {class: '', race: null}, {level: 12}]) {
    assert.equal(read(state(saved, player), 'summary').identityConflict, undefined)
  }
})

test('an observed conflict also disables a full-name Armory fallback', t => {
  t.mock.timers.enable({apis: ['Date'], now: now * 1000})
  const armory = {status: 'known', url: 'https://fixture.invalid/deadbeef-other', data: {gear: [{id: 9999}]}}
  const input = state({job: 'HUNTER'}, {class: 'MAGE', name: 'Deadbeef Other'}, {armory})
  assert.doesNotMatch(JSON.stringify(read(input, 'character', {section: 'equipment'})), /9999|blizzard-armory/)
})

test('a settled race change expires before a class disagreement and reads do not renew it', t => {
  t.mock.timers.enable({apis: ['Date'], now: now * 1000})
  const original = observeIdentity(null, {job: 'HUNTER', race: 'NightElf'})
  const race = observeIdentity(original, {race: 'Dwarf'})
  const both = observeIdentity(race, {class: 'Warrior'})
  assert.match(identityWarning(race), /race change/)
  t.mock.timers.tick(86400_000)
  assert.equal(identityWarning(observeIdentity(race, {race: '矮人'})), undefined)
  assert.match(identityWarning(both), /Verify bank/)
  t.mock.timers.tick(6 * 86400_000)
  assert.equal(identityWarning(observeIdentity(both, {job: '战士'})), undefined)
})

for (const [field, player, days] of [['race', {race: 'Dwarf'}, 2], ['class', {class: 'Warrior'}, 8]]) {
  test('reading unchanged documents cannot renew an expired ' + field + ' warning', t => {
    t.mock.timers.enable({apis: ['Date'], now: now * 1000})
    const saved = {job: 'HUNTER', race: 'NightElf'}
    const identity = observeIdentity(null, saved, player)
    const rebuild = () => state(saved, player, {identity})
    assert.match(read(rebuild(), 'live_status').identityConflict, /same first name/)
    for (const day of [days, 60]) {
      t.mock.timers.setTime((now + day * 86400) * 1000)
      const input = rebuild()
      assert.deepEqual(input.identity, identity)
      assert.equal(read(state(saved, player), 'summary').identityConflict, undefined, 'legacy capture without a stored deadline')
      for (const name of ['live_status', 'summary']) assert.equal(read(input, name).identityConflict, undefined)
    }
  })
}

test('snapshot-only Worker remembers class observations across missing values and switches', async t => {
  t.mock.timers.enable({apis: ['Date'], now: now * 1000})
  const store = new Map()
  const env = {WRITE_TOKEN: 'w'.repeat(32), READ_TOKEN: 'r'.repeat(32), DATA: {
    get: key => JSON.parse(store.get(key) ?? 'null'), put: (key, value) => store.set(key, value),
  }}
  const put = async (id, job) => {
    const req = new Request('https://fixture.invalid/snapshot', {method: 'PUT',
      headers: {Authorization: 'Bearer ' + env.WRITE_TOKEN}, body: JSON.stringify({markets: {}, characters: [{id, job}]})})
    assert.equal((await worker.fetch(req, env)).status, 204)
  }
  const status = async () => {
    const req = new Request('https://fixture.invalid/mcp', {method: 'POST', headers: {Authorization: 'Bearer ' + env.READ_TOKEN},
      body: JSON.stringify({id: 1, method: 'tools/call', params: {name: 'character', arguments: {view: 'status'}}})})
    return (await (await worker.fetch(req, env)).json()).result.structuredContent
  }
  await put(id, 'MAGE')
  await put(id, null)
  await put('other', 'Priest')
  assert.equal((await status()).identityConflict, undefined)
  await put(id, 'Priest')
  assert.match((await status()).identityConflict, /same first name/)
  t.mock.timers.tick(8 * 86400_000)
  await put(id, '牧师')
  assert.equal((await status()).identityConflict, undefined, 'stable evidence clears an old warning')
  // The first post-upgrade write must compare the pre-existing snapshot too.
  store.set('latest', JSON.stringify({markets: {}, characters: [{id: 'legacy', job: 'Mage'}]}))
  await put('legacy', 'Warrior')
  assert.match((await status()).identityConflict, /same first name/)
  store.set('latest', JSON.stringify({markets: {}, characters: [{id: 'switched', job: 'Hunter'}]}))
  await put('other', 'Priest')
  await put('switched', 'Warrior')
  assert.match((await status()).identityConflict, /same first name/)
})
