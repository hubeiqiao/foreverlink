import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The release workflow publishes this section, and stops without one.
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const version = read('addon/ForeverLink/ForeverLink.toc').match(/^## Version:\s*(\S+)/m)[1];
const sections = new Map(read('docs/RELEASE-NOTES.md').split(/^## /m).slice(1)
  .map(text => [text.slice(0, text.indexOf('\n')), text.slice(text.indexOf('\n')).trim()]));
assert.ok(sections.get(version), `docs/RELEASE-NOTES.md needs a "## ${version}" section`);
assert.match(read('.github/workflows/helper.yml'), /--notes-file notes\.md/);
console.log('release notes OK');
