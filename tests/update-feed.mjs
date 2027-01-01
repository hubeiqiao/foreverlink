// A signed feed for the newest notes, with a key made for this run. tests/update_window.py shows it.
import {generateKeyPairSync} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {appcast, signedXml} from '../site/appcast.mjs'
import {releaseNotes} from '../site/changes.mjs'
import {releaseManifest} from '../tools/helper-release.mjs'

const {publicKey, privateKey} = generateKeyPairSync('ed25519')
const key = publicKey.export({format: 'der', type: 'spki'}).subarray(-32).toString('base64')
const markdown = readFileSync(new URL('../docs/RELEASE-NOTES.md', import.meta.url), 'utf8')
const [{version}] = releaseNotes(markdown)
const doc = releaseManifest('v' + version, version, {'ForeverLinkSetup.exe': Buffer.from('fixture')},
  privateKey.export({format: 'der', type: 'pkcs8'}).toString('base64'), key, markdown)
// Not through a pipe: Windows PowerShell would change the Chinese text.
writeFileSync(process.argv[2], JSON.stringify({key, feed: signedXml(appcast(doc, 'windows'), doc.updates.feeds.windows)}))
