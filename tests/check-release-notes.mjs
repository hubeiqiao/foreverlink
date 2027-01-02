import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { handle } from '../site/router.mjs';
import { appcast, numeric, newer, updateFiles } from '../site/appcast.mjs';
import { complete, releaseNotes } from '../site/changes.mjs';
import { releaseManifest } from '../tools/helper-release.mjs';

// The GitHub release, the update window and the site's "What changed" page all show this document.
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const markdown = read('docs/RELEASE-NOTES.md');
const addon = read('addon/ForeverLink/ForeverLink.toc').match(/^## Version:\s*(\S+)/m)[1];
const helper = JSON.parse(read('data/helper-release.json')).version;
const sections = new Map(releaseNotes(markdown).map(notes => [notes.version, notes]));
assert.deepEqual(releaseNotes(markdown.replace(/\r?\n/g, '\r\n')), [...sections.values()]);  // As Git writes it on Windows.
const problems = [addon, helper].filter(version => !sections.has(version)).map(version => `${version} has no section`);
for (const [version, notes] of sections) {
  if (newer(version, '0.4.82') && !complete(notes)) problems.push(`${version} has ${notes.en.length} English and ${notes.zh.length} Chinese notes`);
}
assert.deepEqual(problems, [], 'docs/RELEASE-NOTES.md: give every version the same notes in English and Chinese');

// The next release must fit the update window, with file names and sizes as long as real ones.
const pair = generateKeyPairSync('ed25519');
const key = pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
const secret = pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const names = ['ForeverLinkSetup.exe', 'ForeverLinkSetup-macos', 'ForeverLink-macos.dmg', 'ForeverLink-plugin.zip', 'SHA256SUMS.txt', 'ForeverLink-v0.4.100-forever.zip'];
for (const version of new Set([helper, [...sections.keys()][0]])) {
  releaseManifest('v' + version, version, Object.fromEntries(names.map(name => [name, Buffer.from(name)])), secret, key, markdown);
}

// Both pages list every released version, newest first, and none that nobody can install yet.
const page = async (path, notes = markdown) => (await handle(new Request('https://wowforeverlink.com' + path), { notes })).text();
for (const [path, lang] of [['/changes', 'en'], ['/zh/changes', 'zh']]) {
  const html = await page(path);
  const listed = [...html.matchAll(/<section id="([\d.]+)">/g)].map(([, version]) => version);
  assert.equal(listed[0], addon, path);
  for (const version of listed) {
    assert.match(version, numeric);
    for (const note of sections.get(version)[lang]) assert.ok(html.replace(/<\/?code>/g, '').includes(note.replaceAll('`', '').replace(/</g, '&lt;')), note);
  }
  assert.ok(!(await page(path, '## 99.0.0\n\n- Later.\n- 以后。\n\n' + markdown)).includes('99.0.0'));
  assert.ok((await page(path, `## ${addon}\n\n- A <b> & c.\n- 一 <b> & 二。\n`)).includes(lang === 'en' ? 'A &lt;b&gt; &amp; c.' : '一 &lt;b&gt; &amp; 二。'));
}
assert.match(read('.github/workflows/helper.yml'), /--notes-file notes\.md/);
// Each update window leaves out the notes of the other system, the same ones in both languages.
const feed = platform => appcast({ tag: 'v9.9.9', assets: { [updateFiles[platform]]: { size: 1, edSignature: 'x' } },
  updates: { helper: '9.9.9', notes: { en: ['On Windows, W1', 'On a Mac, M1', 'B1'], zh: ['W2', 'M2', 'B2'] } } }, platform);
for (const [platform, has, not] of [['mac', 'M', 'W'], ['windows', 'W', 'M']]) for (const n of [1, 2]) {
  assert.ok(feed(platform).includes(has + n) && feed(platform).includes('B' + n) && !feed(platform).includes(not + n), platform);
}
console.log('release notes OK');
