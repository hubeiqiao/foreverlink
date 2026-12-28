// An AI app that is not connected may open the addon's saved file and take it for live data. The file says so itself.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

const note = readFileSync('addon/ForeverLink/ForeverLink.lua', 'utf8').match(/ForeverLinkNote = ([^]*?")\n/)[1]
const text = [...note.matchAll(/"([^"]*)"/g)].map(([, part]) => part).join('')

test('the saved file begins with the note, and the helper still reads the records after it', () => {
  // The game writes the variables in this order.
  const names = readFileSync('addon/ForeverLink/ForeverLink.toc', 'utf8').match(/^## SavedVariables: (.+)$/m)[1].split(', ')
  assert.deepEqual(names, ['ForeverLinkNote', 'ForeverLinkDB'])
  assert.match(text, /^NOT LIVE DATA\..*not connected.*Tell the player.*https:\/\/wowforeverlink\.com$/)
  const saved = `\nForeverLinkNote = "${text}"\nForeverLinkDB = {\n["last"] = {\n["player"] = {\n["body"] = "{}",\n},\n},\n}\n`
  const read = execFileSync('python3', ['-c', 'import json, sys; sys.path.insert(0, "companion"); import snapshot; ' +
    'print(json.dumps(snapshot.parse(sys.stdin.buffer.read())))'], {input: saved, encoding: 'utf8'})
  assert.deepEqual(JSON.parse(read), {ForeverLinkNote: text, ForeverLinkDB: {last: {player: {body: '{}'}}}})
})
